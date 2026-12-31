import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import type { TransferWay } from '@mercon/shared-types';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BankFeeFields } from '@/components/expenses/BankFeeFields';
import { expenseService, type Expense, type UpdateExpensePayload } from '@/services/expenseService';
import { financeService } from '@/services/financeService';
import { feeProblem, suggestFee, usualFee } from '@/lib/expenses/bankFee';
import { lastPayFrom, payFromOptions, suggestPayFrom } from '@/lib/expenses/expenseForm';
import { expenseRef, todayIso } from '@/lib/expenses/expenseMeta';
import { formatMoney } from '@/lib/finance/format';
import { appCurrency, cur } from '@/lib/currency';

const NONE = '__none';
const label = 'text-[11px] font-medium text-muted-foreground';

interface Row {
  account: string;
  way: TransferWay | '';
  fee: string;
}

export interface PaidItem {
  expense: Expense;
  payload: UpdateExpensePayload;
}

/**
 * Checks the payment before expenses are marked as paid: the date, the account, and what the bank
 * took. Several expenses each have their own transfer, or were sent together as one with one fee.
 */
export function MarkPaidDialog({ items, onClose, onConfirm, saving }: { items: Expense[] | null; onClose: () => void; onConfirm: (paid: PaidItem[]) => void; saving: boolean }) {
  const open = Boolean(items?.length);
  const banks = useQuery({ queryKey: ['bank-accounts'], queryFn: () => financeService.getBankAccounts(), enabled: open });
  const setup = useQuery({ queryKey: ['expenses', 'ledger-setup'], queryFn: expenseService.getLedgerSetup, staleTime: 60_000, enabled: open });
  const payFrom = useMemo(() => payFromOptions((banks.data?.data ?? []) as any[]), [banks.data]);
  const prices = setup.data?.bank_transfer_prices;
  const currency = appCurrency();
  const ready = !banks.isLoading && !setup.isLoading;

  const [date, setDate] = useState(todayIso());
  const [together, setTogether] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);

  // One line per payment sent
  const payments = useMemo(() => {
    const list = items ?? [];
    if (!together) return list.map((e) => ({ key: e.id, title: e.payee || e.category, sub: expenseRef(e), amount: Number(e.amount) || 0, method: e.payment_method ?? '', account: e.paymentAccountId ?? '' }));
    const amount = Math.round(list.reduce((s, e) => s + (Number(e.amount) || 0), 0) * 100) / 100;
    return [{ key: 'all', title: `${list.length} expenses in one transfer`, sub: list.map(expenseRef).join(', '), amount, method: 'Bank Transfer', account: '' }];
  }, [items, together]);

  const isBank = (accountId: string) => payFrom.some((a) => a.accountId === accountId && !a.is_cash);

  useEffect(() => {
    if (!open) return;
    setDate(items?.length === 1 ? items[0].bill_paid_date?.slice(0, 10) || todayIso() : todayIso());
    setTogether(false);
  }, [open, items]);

  useEffect(() => {
    if (!open || !ready) return;
    const remembered = lastPayFrom();
    setRows(
      payments.map((p) => {
        const account = p.account || suggestPayFrom(p.method, payFrom, remembered);
        return { account, ...(isBank(account) ? suggestFee(p.amount, account, p.method, '', prices, currency) : { way: '' as const, fee: '' }) };
      }),
    );
    // Refilled when the payments change, not when a background refresh brings the same banks and prices
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ready, payments]);

  const change = (i: number, next: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...next } : r)));
  const filled = ready && rows.length === payments.length;
  const bad = rows.some((r) => isBank(r.account) && feeProblem(r.fee));
  const feeTotal = rows.reduce((s, r) => s + (isBank(r.account) ? Number(r.fee) || 0 : 0), 0);
  const amountTotal = (items ?? []).reduce((s, e) => s + (Number(e.amount) || 0), 0);

  const confirm = () => {
    if (!items || !filled || bad) return;
    onConfirm(
      items.map((expense, i) => {
        const row = rows[together ? 0 : i];
        const bank = isBank(row.account);
        return {
          expense,
          payload: {
            status: 'Paid',
            bill_paid_date: date || todayIso(),
            payment_account_id: row.account || null,
            // One transfer has one fee: it is kept on the first of its expenses
            bank_fee: bank && (!together || i === 0) ? Number(row.fee) || 0 : 0,
            transfer_way: bank ? row.way || null : null,
          },
        };
      }),
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-4 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-base">{items?.length === 1 ? `Mark ${expenseRef(items[0])} as paid` : `Mark ${items?.length ?? 0} expenses as paid`}</DialogTitle>
          <DialogDescription className="text-xs">Check what the bank took. The fee is kept apart from the cost, as bank charges.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          <div className="space-y-1">
            <Label htmlFor="paid-date" className={label}>Paid on</Label>
            <Input id="paid-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 w-40 text-sm" />
          </div>
          {(items?.length ?? 0) > 1 && (
            <label className="flex h-9 cursor-pointer items-center gap-2 text-xs text-foreground">
              <Checkbox checked={together} onCheckedChange={(c) => setTogether(Boolean(c))} aria-label="Sent together as one transfer" />
              Sent together as one transfer (one fee)
            </label>
          )}
        </div>

        <div className="-mx-1 min-h-0 flex-1 space-y-3 overflow-y-auto px-1">
          {!filled && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Loading bank accounts…</p>}
          {filled &&
            payments.map((p, i) => {
              const row = rows[i];
              return (
                <div key={p.key} className="space-y-3 rounded-lg border p-3">
                  <div className="flex items-start justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{p.title}</p>
                      <p className="truncate text-[11px] text-muted-foreground">{p.sub}</p>
                    </div>
                    <p className="fin-num shrink-0 font-semibold text-foreground">{cur()} {formatMoney(p.amount)}</p>
                  </div>
                  <div className="space-y-1">
                    <Label className={label}>Paid from</Label>
                    <Select
                      value={row.account || NONE}
                      onValueChange={(v) => {
                        const account = v === NONE ? '' : v;
                        change(i, { account, ...(isBank(account) ? suggestFee(p.amount, account, p.method, row.way, prices, currency) : { way: '', fee: '' }) });
                      }}
                    >
                      <SelectTrigger className="h-9 text-sm" aria-label={`Paid from, ${p.title}`}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE} className="text-xs text-muted-foreground">{payFrom.length ? 'Not set' : 'No bank or cash accounts yet'}</SelectItem>
                        {payFrom.map((a) => (
                          <SelectItem key={a.accountId} value={a.accountId} className="text-xs">
                            {a.name}
                            <span className="text-muted-foreground"> · {a.is_cash ? 'cash' : 'bank'}</span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {isBank(row.account) && (
                    <BankFeeFields
                      idPrefix={`paid-${i}`}
                      amount={p.amount}
                      way={row.way}
                      fee={row.fee}
                      usualFee={usualFee(row.way, p.amount, row.account, prices, currency)}
                      onWay={(w) => change(i, suggestFee(p.amount, row.account, p.method, w, prices, currency))}
                      onFee={(fee) => change(i, { fee })}
                    />
                  )}
                </div>
              );
            })}
        </div>

        <DialogFooter className="items-center gap-2 sm:justify-between">
          <p className="fin-num text-xs text-muted-foreground">
            {feeTotal > 0 ? `${formatMoney(amountTotal)} + fee ${formatMoney(feeTotal)} = ` : 'Total '}
            <span className="font-semibold text-foreground">{cur()} {formatMoney(amountTotal + feeTotal)}</span>
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" className="h-9 text-xs" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button type="button" size="sm" className="h-9 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={confirm} disabled={saving || !filled || bad}>
              {saving && <Loader2 className="size-3.5 animate-spin" />} Mark as paid
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
