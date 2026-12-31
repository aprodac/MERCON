import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ExternalLink, FileText, MoreHorizontal, RefreshCw, StickyNote } from 'lucide-react';
import { toast } from 'sonner';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Chip } from '@/components/ui/chip';
import ConfirmModal from '@/components/ui/ConfirmModal';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { Figure, FigureStrip } from '@/components/finance/kit/FigureStrip';
import { ScrollTableCard } from '@/components/finance/kit/ScrollTableCard';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { PayDialog } from '@/components/payroll/PayDialog';
import { STATUS_TONE, fail, monthLabel, openPayslips, usePayrollInvalidation } from '@/lib/payroll';
import { cur } from '@/lib/currency';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { payrollService, type PayrollItem, type PayrollItemInput, type PayrollRunDetail } from '@/services/payrollService';

type NumberKey = 'overtime_hours' | 'bonus' | 'absent_days' | 'other_deduction' | 'advance_recovery';
const TH = 'px-2 py-2 font-medium';
const salaryOf = (i: PayrollItem) => i.base_salary + i.housing_allowance + i.transport_allowance + i.food_allowance + i.other_allowance;
const sum = (items: PayrollItem[], f: (i: PayrollItem) => number) => Math.round(items.reduce((t, i) => t + f(i), 0) * 100) / 100;

/** A figure typed in the table; saved when you leave the box or press Enter. */
function Cell({ item, field, label, onSave, max, disabled }: { item: PayrollItem; field: NumberKey; label: string; onSave: (b: PayrollItemInput) => void; max?: number; disabled?: boolean }) {
  const saved = item[field] ? String(item[field]) : '';
  const [text, setText] = useState(saved);
  useEffect(() => setText(saved), [saved]);
  const commit = () => {
    const v = Number(text) || 0;
    if (v === item[field]) return setText(saved);
    if (v < 0 || (max !== undefined && v > max + 0.005)) {
      toast.error(v < 0 ? 'This can’t be negative.' : `${item.name} has ${formatMoney(max)} in open advances.`);
      return setText(saved);
    }
    onSave({ [field]: v });
  };
  return (
    <Input
      type="number" inputMode="decimal" min={0} step="any" value={text} placeholder="0" disabled={disabled} aria-label={`${label}, ${item.name}`}
      onChange={(e) => setText(e.target.value)} onBlur={commit} onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      className="fin-num ml-auto h-7 w-[72px] px-2 text-right text-xs"
    />
  );
}

/** One person's sum, opened from their net pay. */
function Breakdown({ i, children }: { i: PayrollItem; children: ReactNode }) {
  const rows: [string, number][] = [
    ['Basic salary', i.base_salary], ['Housing', i.housing_allowance], ['Transport', i.transport_allowance], ['Food', i.food_allowance], ['Other allowances', i.other_allowance],
    [`Overtime, ${i.overtime_hours} hours`, i.overtime_amount], ['Bonus', i.bonus], [`Absent ${i.absent_days} days`, -i.absence_amount], ['GOSI, their share', -i.gosi_employee],
    ['Taken off every month', -i.fixed_deduction], ['Fine or other deduction', -i.other_deduction], ['Advance taken back', -i.advance_recovery],
  ];
  return (
    <Popover>
      <PopoverTrigger className="fin-num font-semibold underline decoration-dotted underline-offset-2 outline-none hover:decoration-solid focus-visible:ring-2 focus-visible:ring-ring">{children}</PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-1 p-3 text-xs">
        <p className="font-semibold">{i.name}</p>
        <p className="pb-1 text-[11px] text-muted-foreground">{i.days_paid} days employed this month</p>
        {rows.filter(([, v]) => v !== 0).map(([l, v]) => <p key={l} className="flex justify-between gap-2"><span className="text-muted-foreground">{l}</span><span className="fin-num">{v < 0 ? `−${formatMoney(-v)}` : formatMoney(v)}</span></p>)}
        <p className="flex justify-between border-t pt-1 font-semibold"><span>Net pay</span><span className="fin-num">{formatMoney(i.net)}</span></p>
        {i.gosi_employer > 0 && <p className="flex justify-between pt-1 text-[11px] text-muted-foreground"><span>GOSI the company pays on top</span><span className="fin-num">{formatMoney(i.gosi_employer)}</span></p>}
      </PopoverContent>
    </Popover>
  );
}

function Note({ i, onSave }: { i: PayrollItem; onSave: (b: PayrollItemInput) => void }) {
  const [text, setText] = useState(i.note ?? '');
  return (
    <Popover onOpenChange={(o) => { if (o) setText(i.note ?? ''); else if ((text.trim() || null) !== i.note) onSave({ note: text.trim() || null }); }}>
      <PopoverTrigger aria-label={`Note for ${i.name}`} title={i.note ?? 'Add a note'} className={cn('rounded p-1 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring', i.note ? TONE_CLASSES.info.fg : 'text-muted-foreground/50')}><StickyNote className="size-3.5" /></PopoverTrigger>
      <PopoverContent className="w-72 space-y-1.5 p-3 text-xs">
        <p className="font-medium">Note, printed on the payslip</p>
        <Input autoFocus value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder="Traffic fine 12 Dec" className="h-8 text-xs" />
      </PopoverContent>
    </Popover>
  );
}

/** One month's payroll: fill in the draft, approve it (posts the cost), then record the payments. */
export default function PayrollRunPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const invalidate = usePayrollInvalidation();
  const key = useMemo(() => ['payroll', 'run', id], [id]);
  const q = useQuery({ queryKey: key, queryFn: () => payrollService.run(id) });
  const run = q.data;
  const [confirm, setConfirm] = useState<'approve' | 'reopen' | 'delete' | { undo: string; amount: number } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [paying, setPaying] = useState<PayrollItem[] | 'GOSI' | null>(null);
  const store = (r: PayrollRunDetail) => queryClient.setQueryData(key, r);

  // One after the other, so an earlier answer never overwrites a later one
  const edit = useMutation({
    mutationKey: ['payroll-edit', id], scope: { id: `payroll-${id}` },
    mutationFn: ({ item, b }: { item: string; b: PayrollItemInput }) => payrollService.editItem(id, item, b),
    onSuccess: store,
    onError: (e) => { fail(e); queryClient.invalidateQueries({ queryKey: key }); },
  });
  const saving = useIsMutating({ mutationKey: ['payroll-edit', id] }) > 0;
  const act = useMutation({
    mutationFn: async (what: 'approve' | 'reopen' | 'delete' | 'refresh' | { undo: string }) => {
      if (what === 'approve') return payrollService.approve(id, sum(run!.items.filter((i) => i.included), (i) => i.net));
      if (what === 'reopen') return payrollService.reopen(id);
      if (what === 'refresh') return payrollService.refreshRun(id);
      if (what === 'delete') { await payrollService.deleteRun(id); return null; }
      return payrollService.undoPayment(what.undo);
    },
    onSuccess: (r, what) => {
      setConfirm(null);
      toast.success(what === 'approve' ? 'Payroll approved and in the ledger' : what === 'reopen' ? 'Back to a draft. Its ledger entry is reversed.' : what === 'refresh' ? 'Up to date' : what === 'delete' ? 'Draft deleted' : 'Payment undone');
      if (r) { store(r); invalidate(); } else { invalidate(); navigate('/payroll/runs'); }
    },
    onError: (e) => { setConfirm(null); fail(e); queryClient.invalidateQueries({ queryKey: key }); },
  });

  if (!run) {
    return (
      <DashboardLayout active="payroll" title="Payroll" backTo="/payroll/runs" backLabel="Payroll">
        <div className="mx-auto max-w-6xl space-y-2 p-4">{q.isError ? <p className="py-12 text-center text-sm text-muted-foreground">This payroll could not be opened.</p> : Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
      </DashboardLayout>
    );
  }

  const draft = run.status === 'Draft';
  const inRun = run.items.filter((i) => i.included);
  const rows = draft ? run.items : inRun;
  const net = sum(inRun, (i) => i.net);
  const gosi = sum(inRun, (i) => i.gosi_employee + i.gosi_employer);
  const taken = sum(inRun, (i) => i.gross - i.net);
  const paid = sum(inRun, (i) => (i.payment_id ? i.net : 0));
  const unpaid = inRun.filter((i) => !i.payment_id && i.net > 0);
  const chosen = unpaid.filter((i) => picked.has(i.id));
  const toPay = chosen.length ? chosen : unpaid;
  const payments = run.payments.filter((p) => !p.undone);
  const gosiPaid = payments.some((p) => p.kind === 'GOSI');
  const below = inRun.filter((i) => i.net < 0);
  const blocked = !run.accounts_ready || !run.period_open || below.length > 0 || inRun.length === 0;
  const wholeMonth = run.rules.day_basis === '30' ? 30 : Number(run.month_end.slice(8));
  const label = monthLabel(run.month);
  const save = (item: string) => (b: PayrollItemInput) => edit.mutate({ item, b });
  const toggle = (itemId: string, on: boolean) => setPicked((p) => { const n = new Set(p); if (on) n.add(itemId); else n.delete(itemId); return n; });

  const notes: ReactNode[] = [];
  if (draft && !run.accounts_ready) notes.push(<>Choose the ledger accounts in <Link className="font-medium underline" to="/payroll/settings">Payroll settings</Link> before approving.</>);
  if (draft && !run.period_open) notes.push(<>No open accounting period covers {formatDate(run.month_end)}. <Link className="font-medium underline" to="/finance/periods">Open one in Period close</Link>.</>);
  const noSalary = run.missing.filter((m) => !m.has_salary);
  const newPeople = run.missing.filter((m) => m.has_salary);
  if (noSalary.length) notes.push(<>No salary this month, so not in the payroll: {noSalary.map((m, i) => <span key={m.employee_id}>{i > 0 && ', '}<Link className="font-medium underline" to={`/payroll/salaries?person=${m.employee_id}`}>{m.name}</Link></span>)}.</>);
  if (newPeople.length) notes.push(<>Not in this draft yet: {newPeople.map((m) => m.name).join(', ')}. Click “Update from salary setup”.</>);
  if (below.length) notes.push(<>More is taken off than earned: {below.map((i) => i.name).join(', ')}.</>);
  if (run.salary_expenses.count > 0) notes.push(<>{run.salary_expenses.count} Salary {run.salary_expenses.count === 1 ? 'expense' : 'expenses'} of {cur()} {formatMoney(run.salary_expenses.amount)} {run.salary_expenses.count === 1 ? 'is' : 'are'} already recorded for {label}. If they are for the same people, delete them in <Link className="font-medium underline" to="/expenses">Expenses</Link> so the cost isn&apos;t counted twice.</>);

  return (
    <DashboardLayout active="payroll" title={label} backTo="/payroll/runs" backLabel="Payroll" fixedViewport>
      <div className="mx-auto flex h-full w-full max-w-7xl min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 max-md:h-auto max-md:overflow-y-auto">
        <FigureStrip className="flex-none shrink-0">
          <div className="px-2"><Chip tone={STATUS_TONE[run.status]}>{run.status}</Chip></div>
          <Figure label="Net pay" count={inRun.length} value={`${cur()} ${formatMoney(net)}`} />
          <Figure label="Pay before deductions" value={formatMoney(sum(inRun, (i) => i.gross))} />
          <Figure label="Taken off" value={formatMoney(taken)} />
          <Figure label="GOSI to pay" value={formatMoney(gosi)} tone={!draft && gosi > 0 && !gosiPaid ? TONE_CLASSES.warning.fg : null} />
          {!draft && <Figure label="Still to pay" value={formatMoney(net - paid)} tone={net - paid > 0.005 ? TONE_CLASSES.warning.fg : TONE_CLASSES.positive.fg} />}
          <div className="ml-auto flex items-center gap-2 pr-1">
            {draft ? (
              <>
                <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={act.isPending || saving} onClick={() => act.mutate('refresh')}><RefreshCw className="size-3.5" /> Update from salary setup</Button>
                <Button size="sm" className="h-8 bg-brand text-xs text-white hover:bg-brand-hover" disabled={blocked} onClick={() => setConfirm('approve')}>Approve</Button>
              </>
            ) : (
              <>
                <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => openPayslips(run.id)}><FileText className="size-3.5" /> Payslips</Button>
                {gosi > 0 && !gosiPaid && <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setPaying('GOSI')}>Pay GOSI</Button>}
                {unpaid.length > 0 && <Button size="sm" className="h-8 bg-brand text-xs text-white hover:bg-brand-hover" onClick={() => setPaying(toPay)}>Pay {chosen.length ? `${chosen.length} chosen` : `all ${unpaid.length}`}</Button>}
              </>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger aria-label="More" className="flex size-8 items-center justify-center rounded-md outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><MoreHorizontal className="size-4" /></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {draft ? <DropdownMenuItem className="text-xs text-chip-negative-fg" onClick={() => setConfirm('delete')}>Delete this draft</DropdownMenuItem>
                  : <DropdownMenuItem className="text-xs" disabled={payments.length > 0} onClick={() => setConfirm('reopen')}>{payments.length ? 'Reopen (undo payments first)' : 'Reopen for changes'}</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </FigureStrip>

        {notes.length > 0 && (
          <ul className={cn('shrink-0 space-y-1 rounded-xl border px-4 py-2.5 text-xs text-foreground', TONE_CLASSES.warning.bg, TONE_CLASSES.warning.border)}>
            {notes.map((n, i) => <li key={i} className="flex gap-2"><AlertTriangle className={cn('mt-0.5 size-3.5 shrink-0', TONE_CLASSES.warning.fg)} /><span>{n}</span></li>)}
          </ul>
        )}

        <ScrollTableCard
          footer={!draft && (payments.length > 0 || run.entry) ? (
            <div className="flex w-full flex-wrap items-center gap-x-5 gap-y-1.5">
              {run.entry && <Link to={`/finance/journal-entries/${run.entry.id}`} className="inline-flex items-center gap-1 font-medium underline underline-offset-2">Entry {run.entry.ref_id} <ExternalLink className="size-3" /></Link>}
              {payments.map((p) => (
                <span key={p.id} className="inline-flex items-center gap-1.5">
                  <span className="text-muted-foreground">{formatDate(p.paid_date)}</span>
                  {p.kind === 'GOSI' ? 'GOSI' : `${p.people} ${p.people === 1 ? 'person' : 'people'}`}
                  <span className="fin-num font-medium">{formatMoney(p.amount)}</span>
                  <span className="text-muted-foreground">from {p.account}</span>
                  {p.journal_entry_id && <Link to={`/finance/journal-entries/${p.journal_entry_id}`} className="underline underline-offset-2">Entry</Link>}
                  <button type="button" className={cn('underline underline-offset-2', TONE_CLASSES.negative.fg)} onClick={() => setConfirm({ undo: p.id, amount: p.amount })}>Undo</button>
                </span>
              ))}
            </div>
          ) : undefined}
        >
          <table className="w-full min-w-[1020px] text-xs">
            <thead className="sticky top-0 z-20 bg-card text-[11px] text-muted-foreground">
              <tr className="border-b text-left">
                <th className="w-8 px-3 py-2">
                  {!draft && unpaid.length > 0 && <Checkbox aria-label="Choose everyone not paid" checked={chosen.length === unpaid.length} onCheckedChange={(c) => setPicked(c ? new Set(unpaid.map((i) => i.id)) : new Set())} />}
                </th>
                <th className={cn(TH, 'sticky left-0 z-10 bg-card')}>Name</th>
                <th className={cn(TH, 'text-right')}>Salary</th>
                <th className={cn(TH, 'text-right')}>Overtime hours</th>
                <th className={cn(TH, 'text-right')}>Bonus</th>
                <th className={cn(TH, 'text-right')}>Days absent</th>
                <th className={cn(TH, 'text-right')}>Fine / other</th>
                <th className={cn(TH, 'text-right')}>Advance back</th>
                <th className={cn(TH, 'text-right')} title="Their share of GOSI and what is taken off every month">GOSI + monthly</th>
                <th className={cn(TH, 'text-right')}>Net pay</th>
                <th className={TH}>{draft ? '' : 'Paid'}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={11} className="px-3 py-12 text-center text-sm text-muted-foreground">Nobody has a salary for {label} yet. Set salaries in <Link className="font-medium underline" to="/payroll/salaries">Salary setup</Link>, then click “Update from salary setup”.</td></tr>}
              {rows.map((i) => {
                const payment = payments.find((p) => p.id === i.payment_id);
                const num = (f: NumberKey, l: string, max?: number) => (draft ? <Cell item={i} field={f} label={l} max={max} disabled={!i.included} onSave={save(i.id)} /> : <span className="fin-num">{i[f] ? (f === 'overtime_hours' || f === 'absent_days' ? i[f] : formatMoney(i[f])) : '—'}</span>);
                return (
                  <tr key={i.id} className={cn('border-b border-border/60 hover:bg-muted/40', !i.included && 'text-muted-foreground')}>
                    <td className="px-3 py-1.5">
                      {draft ? <Checkbox checked={i.included} onCheckedChange={(c) => save(i.id)({ included: !!c })} aria-label={`Include ${i.name}`} />
                        : !i.payment_id && i.net > 0 && <Checkbox checked={picked.has(i.id)} onCheckedChange={(c) => toggle(i.id, !!c)} aria-label={`Choose ${i.name}`} />}
                    </td>
                    <td className="sticky left-0 bg-card px-2 py-1.5">
                      <span className={cn('font-medium', i.included && 'text-foreground')}>{i.name}</span>
                      <span className="block text-[11px] text-muted-foreground">{i.job_title || i.ref_id}{i.pay_method === 'Cash' && ' · cash'}</span>
                    </td>
                    <td className="px-2 py-1.5 text-right"><span className="fin-num">{formatMoney(salaryOf(i))}</span>{i.days_paid < wholeMonth && <span className="block text-[11px] text-muted-foreground">{i.days_paid} days</span>}</td>
                    <td className="px-2 py-1.5 text-right">{num('overtime_hours', 'Overtime hours')}{i.overtime_amount > 0 && <span className="fin-num block text-[11px] text-muted-foreground">+{formatMoney(i.overtime_amount)}</span>}</td>
                    <td className="px-2 py-1.5 text-right">{num('bonus', 'Bonus')}</td>
                    <td className="px-2 py-1.5 text-right">{num('absent_days', 'Days absent')}{i.absence_amount > 0 && <span className="fin-num block text-[11px] text-muted-foreground">−{formatMoney(i.absence_amount)}</span>}</td>
                    <td className="px-2 py-1.5 text-right">{num('other_deduction', 'Fine or other deduction')}</td>
                    <td className="px-2 py-1.5 text-right">
                      {draft && i.open_advances === 0 && !i.advance_recovery ? <span className="text-muted-foreground">—</span> : num('advance_recovery', 'Advance taken back', i.open_advances)}
                      {draft && i.open_advances > 0 && <span className="fin-num block text-[11px] text-muted-foreground">owes {formatMoney(i.open_advances)}</span>}
                    </td>
                    <td className="fin-num px-2 py-1.5 text-right text-muted-foreground">{i.gosi_employee + i.fixed_deduction > 0 ? formatMoney(i.gosi_employee + i.fixed_deduction) : '—'}</td>
                    <td className="px-2 py-1.5 text-right">{i.included ? <Breakdown i={i}><span className={i.net < 0 ? TONE_CLASSES.negative.fg : undefined}>{formatMoney(i.net)}</span></Breakdown> : 'Left out'}</td>
                    <td className="whitespace-nowrap px-2 py-1.5">
                      {draft ? <Note i={i} onSave={save(i.id)} /> : (
                        <span className="flex items-center gap-2">
                          {payment ? <span className={TONE_CLASSES.positive.fg}>{formatDate(payment.paid_date)}</span> : i.net > 0 ? <span className={TONE_CLASSES.warning.fg}>Not yet</span> : '—'}
                          <button type="button" aria-label={`Payslip of ${i.name}`} title="Payslip" className="rounded p-1 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" onClick={() => openPayslips(run.id, [i.id])}><FileText className="size-3.5" /></button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollTableCard>
      </div>

      <PayDialog run={run} what={paying} onClose={() => setPaying(null)} onPaid={(r) => { store(r); setPicked(new Set()); invalidate(); }} />
      <ConfirmModal isOpen={confirm === 'approve'} onClose={() => setConfirm(null)} onConfirm={() => act.mutate('approve')} isLoading={act.isPending || saving} title={`Approve ${label}?`} confirmLabel="Approve" message={`The cost goes into the ledger on ${formatDate(run.month_end)}. No money is paid yet.`}>
        <dl className="mt-2 w-full space-y-1 rounded-lg border p-3 text-left text-xs">
          {([['Net pay to owe', net], ['GOSI to owe', gosi], ['Advances taken back', sum(inRun, (i) => i.advance_recovery)], ['Total cost to the company', sum(inRun, (i) => i.gross + i.gosi_employer - i.fixed_deduction - i.other_deduction)]] as [string, number][]).filter(([, v]) => v !== 0).map(([l, v]) => (
            <div key={l} className="flex justify-between gap-3 last:border-t last:pt-1 last:font-semibold"><dt>{l}</dt><dd className="fin-num">{cur()} {formatMoney(v)}</dd></div>
          ))}
        </dl>
      </ConfirmModal>
      <ConfirmModal isOpen={confirm === 'reopen'} onClose={() => setConfirm(null)} onConfirm={() => act.mutate('reopen')} isLoading={act.isPending} title={`Reopen ${label}?`} confirmLabel="Reopen" message="Its ledger entry is reversed with today’s date and it becomes a draft again. What you typed stays." />
      <ConfirmModal isOpen={confirm === 'delete'} onClose={() => setConfirm(null)} onConfirm={() => act.mutate('delete')} isLoading={act.isPending} variant="destructive" title={`Delete the ${label} draft?`} confirmLabel="Delete" message="The overtime, bonuses and other figures typed here are lost. Salaries stay as they are." />
      <ConfirmModal isOpen={!!confirm && typeof confirm === 'object'} onClose={() => setConfirm(null)} onConfirm={() => typeof confirm === 'object' && confirm && act.mutate({ undo: confirm.undo })} isLoading={act.isPending} variant="destructive" title="Undo this payment?" confirmLabel="Undo payment" message={`${cur()} ${formatMoney(typeof confirm === 'object' ? confirm?.amount : 0)} goes back to the bank or cash account with a reversing entry dated today, and is owed again.`} />
    </DashboardLayout>
  );
}
