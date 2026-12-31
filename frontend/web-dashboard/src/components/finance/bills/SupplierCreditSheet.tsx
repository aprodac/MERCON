import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { OpenPeriodLink } from '@/components/finance/kit/FixLink';
import { AlertCircle, Loader2, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import type { Account, AccountingPeriod, Bill } from '@mercon/shared-types';

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { JournalLinesTable } from '@/components/finance/kit/JournalLinesTable';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { apiError } from '@/components/finance/credits/useCreditRefresh';
import { financeService } from '@/services/financeService';
import { todayIso } from '@/lib/expenses/expenseMeta';
import { creditableLeft, splitCredit } from '@/lib/finance/creditNote';
import { formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { cur } from '@/lib/currency';

const NO_PERIOD = 'No open accounting period covers the date.';

export const SUPPLIER_CREDIT_REASONS = ['Goods returned', 'Overcharged', 'Price correction', 'Damaged parts', 'Billed twice'] as const;
const r2 = (n: number) => Math.round(n * 100) / 100;
let seq = 0;
const key = () => `sc-${++seq}`;

interface Row { key: string; description: string; accountId: string; amount: string; taxRate: string }

/**
 * Debit note / purchase return on a bill (roadmap 1.3). Each line reduces a cost account; the VAT
 * comes off input VAT. It comes off what the bill still owes; the rest is supplier credit to use on
 * another of their bills or to receive back as money.
 */
export function SupplierCreditSheet({ bill, onOpenChange }: { bill: Bill | null; onOpenChange: (o: boolean) => void }) {
  const open = bill !== null;
  const queryClient = useQueryClient();
  const { data: periodsRes } = useQuery({ queryKey: ['accountingPeriods'], queryFn: () => financeService.getAccountingPeriods(), enabled: open });
  const { data: accountsRes } = useQuery({ queryKey: ['accounts', 'all'], queryFn: () => financeService.getAccounts({ include_inactive: false }), enabled: open });
  const { data: earlier } = useQuery({ queryKey: ['supplier-credits', 'bill', bill?.id], queryFn: () => financeService.getSupplierCredits({ bill_id: bill!.id }), enabled: open });
  const accounts = ((accountsRes?.data ?? []) as Account[]).filter((a) => a.is_postable !== false && (a.account_type === 'Expense' || a.account_type === 'Asset'));

  const total = Number(bill?.total_amount ?? 0);
  const subtotal = Number(bill?.subtotal ?? 0);
  const billRate = subtotal > 0 ? r2((Number(bill?.tax_amount ?? 0) / subtotal) * 100) : 0;
  const balance = Number(bill?.balance_due ?? 0);
  const creditable = creditableLeft(total, (earlier ?? []).filter((c) => c.status === 'Issued').reduce((t, c) => t + c.total_amount, 0));
  const ref = bill?.ref_id ?? 'the bill';

  const [rows, setRows] = useState<Row[]>([]);
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(todayIso());
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setRows([]);
    setReason('');
    setDate(todayIso());
    setTried(false);
  }, [open, bill?.id]);

  const fig = useMemo(() => {
    const ls = rows.map((r) => ({ amount: r2(Number(r.amount) || 0), tax: r2(((Number(r.amount) || 0) * (Number(r.taxRate) || 0)) / 100) }));
    const sub = r2(ls.reduce((t, l) => t + l.amount, 0));
    const tax = r2(ls.reduce((t, l) => t + l.tax, 0));
    return { sub, tax, total: r2(sub + tax) };
  }, [rows]);
  const split = splitCredit(fig.total, balance);
  const periodOpen = useMemo(() => {
    const d = new Date(`${date}T12:00:00`);
    return ((periodsRes?.data ?? []) as AccountingPeriod[]).some((p) => p.status === 'Open' && d >= new Date(p.start_date) && d <= new Date(p.end_date));
  }, [date, periodsRes]);
  const problems = [
    !rows.length && 'Add at least one line.',
    rows.some((r) => !r.description.trim()) && 'Every line needs a description.',
    rows.some((r) => !r.accountId) && 'Pick the cost account each line reduces.',
    rows.some((r) => !(Number(r.amount) > 0)) && 'Line amounts must be above zero.',
    fig.total - creditable > 0.005 && `The credit is more than is left to credit on this bill (${creditable.toFixed(2)}).`,
    !reason.trim() && 'Say why the supplier credit is issued.',
    !periodOpen && NO_PERIOD,
  ].filter(Boolean) as string[];

  const fromLine = (l: NonNullable<Bill['lines']>[number]) =>
    setRows((c) => [...c, { key: key(), description: l.description, accountId: l.accountId ?? '', amount: String(Number(l.amount)), taxRate: String(billRate) }]);
  const change = (k: string, p: Partial<Row>) => setRows((c) => c.map((r) => (r.key === k ? { ...r, ...p } : r)));
  const accName = (id: string) => accounts.find((a) => a.id === id)?.name ?? 'Cost account';

  const save = async () => {
    if (!bill || saving) return;
    if (problems.length) return setTried(true);
    setSaving(true);
    try {
      const c = await financeService.createSupplierCredit(bill.id, {
        credit_date: date,
        reason: reason.trim(),
        lines: rows.map((r) => ({ description: r.description.trim(), account_id: r.accountId, amount: Number(r.amount), tax_rate: Number(r.taxRate) || 0 })),
      });
      toast.success(c.remaining_amount > 0 ? `${c.ref_id} issued: ${cur()} ${formatMoney(c.remaining_amount)} is supplier credit — use it on another bill or record the money back` : `${c.ref_id} issued: ${cur()} ${formatMoney(c.total_amount)} off ${ref}`);
      ['bills', 'supplier-credits', 'finance-reports', 'journalEntries'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
      onOpenChange(false);
    } catch (err) {
      toast.error(apiError(err, 'The supplier credit could not be issued.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-[640px]">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">Supplier credit / purchase return on {ref}</SheetTitle>
          <SheetDescription className="text-xs">
            {bill?.provider?.name ?? bill?.payee_name ?? 'Supplier'} · {ref} still owes <span className="fin-num font-medium text-foreground">{cur()} {formatMoney(balance)}</span> · up to{' '}
            <span className="fin-num font-medium text-foreground">{cur()} {formatMoney(creditable)}</span> can be credited. Anything beyond what is owed becomes supplier credit.
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">Credit from the bill</p>
            <div className="flex flex-wrap gap-1.5">
              {(bill?.lines ?? []).slice(0, 12).map((l) => (
                <button key={l.id} type="button" onClick={() => fromLine(l)} disabled={rows.some((r) => r.description === l.description)} className="max-w-[280px] truncate rounded-md border px-2 py-1 text-muted-foreground hover:bg-muted/60 hover:text-foreground disabled:opacity-40" title={l.description}>
                  + {l.description} · <span className="fin-num">{formatMoney(l.amount)}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-muted-foreground">Lines credited (before VAT)</p>
              <button type="button" className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground" onClick={() => setRows((c) => [...c, { key: key(), description: '', accountId: bill?.lines?.[0]?.accountId ?? '', amount: '', taxRate: String(billRate) }])}>
                <Plus className="size-3" /> Line
              </button>
            </div>
            {rows.length === 0 ? (
              <p className="rounded-xl border border-dashed p-3 text-center text-muted-foreground">Pick from the bill above, or add a line.</p>
            ) : (
              <div className="divide-y divide-border/60 rounded-xl border">
                {rows.map((r) => (
                  <div key={r.key} className="grid grid-cols-[minmax(0,1fr)_10rem_6.5rem_4.5rem_auto] items-center gap-2 px-2 py-1.5">
                    <Input value={r.description} onChange={(e) => change(r.key, { description: e.target.value })} placeholder="What's credited" aria-label="Description" className="h-8 text-xs" />
                    <Select value={r.accountId} onValueChange={(v) => change(r.key, { accountId: v })}>
                      <SelectTrigger className="h-8 text-xs" aria-label="Cost account"><SelectValue placeholder="Cost account" /></SelectTrigger>
                      <SelectContent>{accounts.map((a) => <SelectItem key={a.id} value={a.id} className="text-xs">{a.account_code} · {a.name}</SelectItem>)}</SelectContent>
                    </Select>
                    <Input type="number" inputMode="decimal" min="0" step="0.01" value={r.amount} onChange={(e) => change(r.key, { amount: e.target.value })} placeholder="0.00" aria-label="Amount before VAT" className="fin-num h-8 text-right text-xs" />
                    <div className="relative">
                      <Input type="number" min="0" max="100" step="0.01" value={r.taxRate} onChange={(e) => change(r.key, { taxRate: e.target.value })} aria-label="VAT rate" className="fin-num h-8 pr-5 text-right text-xs" />
                      <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">%</span>
                    </div>
                    <button type="button" onClick={() => setRows((c) => c.filter((x) => x.key !== r.key))} className="text-muted-foreground hover:text-foreground" aria-label="Remove line"><X className="size-3.5" /></button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
            <div className="space-y-1">
              <Label htmlFor="sc-reason" className="text-[11px] text-muted-foreground">Reason</Label>
              <Input id="sc-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Why the supplier credits you" className={cn('h-9 text-sm', tried && !reason.trim() && 'border-chip-negative-border')} />
              <div className="flex flex-wrap gap-1 pt-0.5">
                {SUPPLIER_CREDIT_REASONS.map((x) => (
                  <button key={x} type="button" onClick={() => setReason(x)} className={cn('rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground', reason === x && 'bg-muted text-foreground')}>{x}</button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="sc-date" className="text-[11px] text-muted-foreground">Date</Label>
              <Input id="sc-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={cn('h-9 text-sm', !periodOpen && 'border-chip-warning-border')} />
            </div>
          </div>

          {fig.total > 0 && (
            <div className="space-y-2">
              <div className="space-y-1 rounded-xl border p-3">
                <div className="flex justify-between"><span className="text-muted-foreground">Before VAT</span><span className="fin-num">{formatMoney(fig.sub)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">VAT</span><span className="fin-num">{formatMoney(fig.tax)}</span></div>
                <div className="flex justify-between border-t pt-1 text-sm font-semibold"><span>Credit</span><span className="fin-num">{cur()} {formatMoney(fig.total)}</span></div>
                {balance > 0.005 && <div className="flex justify-between text-muted-foreground"><span>Off {ref}'s balance</span><span className="fin-num">{formatMoney(split.applied)}</span></div>}
                {split.remaining > 0.005 && (
                  <div className={cn('flex justify-between rounded-md px-2 py-1', TONE_CLASSES.info.bg, TONE_CLASSES.info.fg)}>
                    <span>Becomes supplier credit</span><span className="fin-num font-semibold">{formatMoney(split.remaining)}</span>
                  </div>
                )}
              </div>
              <JournalLinesTable
                variant="preview"
                lines={[
                  { account: { name: 'Accounts payable' }, debit: fig.total, credit: 0 },
                  ...rows.filter((r) => Number(r.amount) > 0).map((r) => ({ account: { name: accName(r.accountId) }, debit: 0, credit: r2(Number(r.amount)) })),
                  ...(fig.tax > 0 ? [{ account: { name: 'VAT input' }, debit: 0, credit: fig.tax }] : []),
                ]}
              />
            </div>
          )}

          {tried && problems.length > 0 && (
            <ul className="space-y-1">{problems.map((p) => <li key={p} className={cn('flex items-start gap-1.5', TONE_CLASSES.negative.fg)}><AlertCircle className="mt-px size-3.5 shrink-0" /> <span>{p}{p === NO_PERIOD && <OpenPeriodLink />}</span></li>)}</ul>
          )}
        </div>

        <SheetFooter className="flex-row justify-end gap-2 border-t p-4">
          <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button type="button" size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={save} disabled={saving}>
            {saving && <Loader2 className="size-3.5 animate-spin" />} Issue supplier credit
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
