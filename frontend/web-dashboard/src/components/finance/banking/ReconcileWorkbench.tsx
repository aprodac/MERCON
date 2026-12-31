import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, CheckCircle2, Equal, Landmark, Loader2, Minus, Plus, Scale, Search, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import type { BankAccount, BankReconciliation, BankTransactionRow } from '@mercon/shared-types';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FinanceEmptyState } from '@/components/finance/kit/FinanceEmptyState';
import { ScrollTableCard } from '@/components/finance/kit/ScrollTableCard';
import { SegmentedControl } from '@/components/finance/kit/SegmentedControl';
import { asOfPresetDate } from '@/components/finance/kit/AsOfControl';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { SourceChip } from '@/lib/finance/chips';
import { financeService } from '@/services/financeService';
import { explains, lastReconciliation, linesUpTo, reconcileFigures } from '@/lib/finance/reconcile';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cur } from '@/lib/currency';
import { cn } from '@/lib/utils';

type Side = 'all' | 'in' | 'out';
const SIDES: { value: Side; label: string }[] = [{ value: 'all', label: 'All' }, { value: 'in', label: 'Money in' }, { value: 'out', label: 'Money out' }];
const th = 'h-9 px-3 text-xs font-semibold text-foreground whitespace-nowrap';
const td = 'px-3 py-2 text-xs align-middle';

/** Every line of the account that no statement holds yet (the server sends them in pages). */
async function loadUnreconciled(accountId: string): Promise<BankTransactionRow[]> {
  const rows: BankTransactionRow[] = [];
  for (let page = 1; page <= 50; page++) {
    const { data } = await financeService.getBankAccountTransactions(accountId, { reconciled: 'false', page, per_page: 500 });
    rows.push(...data.rows);
    if (page >= data.pagination.total_pages) break;
  }
  return rows;
}

function Term({ label, value, note, className }: { label: string; value: string; note?: string; className?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className={cn('fin-num truncate text-base font-semibold leading-6 text-foreground', className)}>{value}</p>
      {note && <p className="truncate text-[11px] text-muted-foreground">{note}</p>}
    </div>
  );
}
const Op = ({ icon: Icon }: { icon: typeof Plus }) => <Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground max-md:hidden" />;

/** One account against one bank statement: tick what the statement shows until the difference is 0.00. */
export function ReconcileWorkbench({ account, past, onDone }: { account: BankAccount; past: BankReconciliation[]; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [date, setDate] = useState(asOfPresetDate('today'));
  const [balance, setBalance] = useState('');
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [side, setSide] = useState<Side>('all');
  const [search, setSearch] = useState('');

  const query = useQuery({ queryKey: ['bankAccountTransactions', account.id, 'unreconciled'], queryFn: () => loadUnreconciled(account.id) });
  const { due, later } = useMemo(() => linesUpTo(query.data ?? [], date), [query.data, date]);

  const last = lastReconciliation(past);
  const opening = Number(last ? last.statement_closing_balance : account.opening_balance) || 0;
  const typed = balance.trim() === '' || Number.isNaN(Number(balance)) ? null : Number(balance);
  // Only lines on or before the statement date count, also if they were ticked before the date changed
  const picked = due.filter((l) => ticked.has(l.line_id));
  const f = reconcileFigures(opening, picked, typed);
  const hints = explains(due, ticked, f.difference);
  const beforeLast = Boolean(last && date && date <= last.statement_date.slice(0, 10));

  const words = search.trim().toLowerCase().split(/\s+/);
  const shown = due.filter((l) => {
    if (side === 'in' && l.money_in <= 0) return false;
    if (side === 'out' && l.money_out <= 0) return false;
    const hay = [l.journal_entry.ref_id, l.journal_entry.memo, l.description, formatDate(l.date), l.money_in || l.money_out, formatMoney(l.money_in || l.money_out)].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const shownTicked = shown.filter((l) => ticked.has(l.line_id)).length;

  const tick = (ids: string[], on: boolean) =>
    setTicked((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  const save = useMutation({
    mutationFn: () => financeService.createReconciliation({ bankAccountId: account.id, statement_date: date, statement_closing_balance: typed as number, journalLineIds: picked.map((l) => l.line_id) }),
    onSuccess: () => {
      toast.success(`Reconciled to ${formatDate(date)}: ${picked.length} line${picked.length === 1 ? '' : 's'} matched`);
      ['reconciliations', 'journalEntries', 'bankAccounts', 'bankAccount', 'bankAccountTransactions'].forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
      onDone();
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || 'Could not save the reconciliation'),
  });

  const state = f.difference === null ? 'empty' : f.matched ? 'matched' : 'off';
  const tone = TONE_CLASSES[state === 'matched' ? 'positive' : state === 'off' ? 'negative' : 'neutral'];
  const next = state === 'empty' ? 'Type the closing balance from the statement' : picked.length === 0 ? 'Tick the lines the statement shows' : state === 'off' ? 'The difference must be 0.00' : beforeLast ? `Choose a date after ${formatDate(last?.statement_date)}` : null;

  return (
    <>
      <Card className="shrink-0 gap-0 rounded-xl p-0 shadow-xs">
        <div className="flex flex-wrap items-end gap-3 border-b p-3">
          <span className="mr-auto max-w-sm self-center">
            <span className="block text-sm font-semibold text-foreground">Your bank statement</span>
            <span className="block text-[11px] text-muted-foreground">Type its date and closing balance, then tick the lines it shows.</span>
          </span>
          <div className="space-y-1 max-sm:flex-1">
            <Label htmlFor="rec-date" className="text-[11px] text-muted-foreground">Statement date</Label>
            <Input id="rec-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 w-40 text-xs max-sm:w-full" />
          </div>
          <div className="space-y-1 max-sm:flex-1">
            <Label htmlFor="rec-balance" className="text-[11px] text-muted-foreground">Closing balance ({cur(account.currency)})</Label>
            <Input id="rec-balance" type="number" step="0.01" inputMode="decimal" autoFocus value={balance} onChange={(e) => setBalance(e.target.value)} placeholder="0.00" className="fin-num h-9 w-44 text-right text-sm font-semibold max-sm:w-full" />
          </div>
        </div>
        <div className="flex flex-col gap-3 p-3 lg:flex-row lg:items-center lg:gap-6">
          <div className="grid flex-1 grid-cols-2 gap-3 md:flex md:items-center md:justify-between">
            <Term label="Opening" value={formatMoney(f.opening)} note={last ? `Statement of ${formatDate(last.statement_date)}` : 'Account opening balance'} />
            <Op icon={Plus} />
            <Term label="Money in" value={formatMoney(f.moneyIn)} className={TONE_CLASSES.positive.fg} note={`${picked.filter((l) => l.money_in > 0).length} ticked`} />
            <Op icon={Minus} />
            <Term label="Money out" value={formatMoney(f.moneyOut)} className={TONE_CLASSES.negative.fg} note={`${picked.filter((l) => l.money_out > 0).length} ticked`} />
            <Op icon={Equal} />
            <Term label="Matched balance" value={formatMoney(f.cleared)} note={typed === null ? 'No statement balance yet' : `Statement ${formatMoney(typed)}`} />
          </div>
          <div aria-live="polite" className={cn('flex items-center gap-3 rounded-lg border px-3 py-2 lg:w-60', tone.bg, tone.border, tone.fg)}>
            {state === 'matched' ? <CheckCircle2 className="size-5 shrink-0" /> : state === 'off' ? <AlertTriangle className="size-5 shrink-0" /> : <Scale className="size-5 shrink-0" />}
            <span className="min-w-0">
              <span className="block text-[11px]">{state === 'matched' ? 'It matches' : 'Difference'}</span>
              <span className="fin-num block text-lg font-semibold leading-6">{f.difference === null ? '—' : formatMoney(f.difference, { signed: true })}</span>
            </span>
          </div>
        </div>
      </Card>

      {(beforeLast || hints.size > 0) && (
        <div className={cn('flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-xs', beforeLast ? cn(TONE_CLASSES.warning.bg, TONE_CLASSES.warning.border, TONE_CLASSES.warning.fg) : cn(TONE_CLASSES.info.bg, TONE_CLASSES.info.border, TONE_CLASSES.info.fg))}>
          {beforeLast ? <AlertTriangle className="size-4 shrink-0" /> : <Sparkles className="size-4 shrink-0" />}
          {beforeLast
            ? `This account is already reconciled to ${formatDate(last?.statement_date)}. Choose a later statement date.`
            : `${hints.size === 1 ? 'One line explains' : `${hints.size} lines each explain`} the whole difference. Look for the blue mark below.`}
        </div>
      )}

      <ScrollTableCard
        className="flex-initial"
        toolbar={
          <div className="flex w-full flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-foreground">Lines in the books</span>
            <Chip tone="neutral" size="sm">{due.length}</Chip>
            {later > 0 && <span className="text-[11px] text-muted-foreground">{later} after the statement date {later === 1 ? 'is' : 'are'} not shown</span>}
            <span className="flex-1" />
            <SegmentedControl aria-label="Money in or out" value={side} onChange={setSide} options={SIDES} />
            <div className="relative w-56 max-sm:w-full">
              <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Reference, text or amount" aria-label="Search lines" className="h-8 pl-8 text-xs" />
            </div>
          </div>
        }
      >
        {query.isLoading ? (
          <div className="space-y-3 p-4">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-5 animate-pulse rounded bg-muted" />)}</div>
        ) : query.isError ? (
          <FinanceEmptyState icon={AlertTriangle} title="Could not load the lines" action={{ label: 'Try again', onClick: () => query.refetch() }} />
        ) : due.length === 0 ? (
          <FinanceEmptyState icon={later ? Landmark : CheckCircle2} title={later ? 'No lines up to this date' : 'Every line is reconciled'} description={later ? 'Choose a later statement date.' : 'New payments and transfers of this account will show here.'} />
        ) : (
          <table className="w-full min-w-[760px] text-left">
            <thead className="sticky top-0 z-10 border-b bg-background shadow-xs">
              <tr>
                <th className={cn(th, 'w-10')}>
                  <Checkbox aria-label="Tick every line shown" disabled={!shown.length} checked={shownTicked === 0 ? false : shownTicked === shown.length ? true : 'indeterminate'} onCheckedChange={(v) => tick(shown.map((l) => l.line_id), v === true)} />
                </th>
                <th className={cn(th, 'w-28')}>Date</th>
                <th className={th}>What it was</th>
                <th className={cn(th, 'w-44')}>Type</th>
                <th className={cn(th, 'w-32 text-right')}>Money in</th>
                <th className={cn(th, 'w-32 text-right')}>Money out</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={6} className="py-10 text-center text-xs text-muted-foreground">No line matches.</td></tr>}
              {shown.map((l) => {
                const on = ticked.has(l.line_id);
                const hint = hints.has(l.line_id);
                return (
                  <tr key={l.line_id} onClick={() => tick([l.line_id], !on)} className={cn('cursor-pointer border-b border-border/60 transition-colors hover:bg-muted/40', on && 'bg-chip-positive-bg/50')}>
                    <td className={cn(td, hint ? 'shadow-[inset_3px_0_0_var(--chip-info-dot)]' : on && 'shadow-[inset_3px_0_0_var(--chip-positive-dot)]')} onClick={(e) => e.stopPropagation()}>
                      <Checkbox checked={on} onCheckedChange={(v) => tick([l.line_id], v === true)} aria-label={`${l.journal_entry.ref_id ?? 'Line'} is on the statement`} />
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-muted-foreground')}>{formatDate(l.date)}</td>
                    <td className={cn(td, 'max-w-0')}>
                      <span className="flex items-center gap-2">
                        <span className="truncate font-medium text-foreground">{l.description || l.journal_entry.memo || '—'}</span>
                        {hint && <Chip tone="info" size="sm" icon={Sparkles}>{on ? 'Untick to match' : 'Tick to match'}</Chip>}
                      </span>
                      <span className="block truncate text-[11px] text-muted-foreground">{l.journal_entry.ref_id}{l.journal_entry.status === 'Voided' ? ' · Voided, its reversal is also listed' : ''}</span>
                    </td>
                    <td className={td}><SourceChip type={l.journal_entry.source_type} size="sm" /></td>
                    <td className={cn(td, 'text-right')}>{l.money_in > 0 && <span className={cn('fin-num inline-flex items-center gap-1 font-medium', TONE_CLASSES.positive.fg)}><ArrowDownLeft className="size-3" />{formatMoney(l.money_in)}</span>}</td>
                    <td className={cn(td, 'text-right')}>{l.money_out > 0 && <span className={cn('fin-num inline-flex items-center gap-1 font-medium', TONE_CLASSES.negative.fg)}><ArrowUpRight className="size-3" />{formatMoney(l.money_out)}</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </ScrollTableCard>

      {/* Always in view, however long the list */}
      <div className="sticky bottom-3 z-20 flex flex-wrap items-center gap-3 rounded-xl border bg-card p-2.5 pl-3.5 text-xs shadow-lg sm:pr-24">
        <span className="text-muted-foreground"><span className="font-semibold text-foreground">{picked.length}</span> of {due.length} ticked</span>
        <span className={cn('fin-num rounded-md border px-2 py-0.5 font-semibold', tone.bg, tone.border, tone.fg)}>{f.difference === null ? 'No balance yet' : state === 'matched' ? 'Matches' : `${formatMoney(f.difference, { signed: true })} difference`}</span>
        <span className="min-w-0 flex-1 text-muted-foreground">{next}</span>
        <Button size="sm" onClick={() => save.mutate()} disabled={next !== null || save.isPending} className="h-9 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover">
          {save.isPending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} Complete reconciliation
        </Button>
      </div>
    </>
  );
}
