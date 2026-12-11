import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowRightLeft, Banknote, Loader2, Sparkles, Undo2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { BankAccount, Bill } from '@mercon/shared-types';

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BankAccountPicker } from '@/components/finance/settlement/BankAccountPicker';
import { JournalLinesTable } from '@/components/finance/kit/JournalLinesTable';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { RowMenu } from '@/components/finance/credits/CreditNoteList';
import { apiError } from '@/components/finance/credits/useCreditRefresh';
import { StatusChip } from '@/lib/finance/chips';
import { allocateOldestFirst, allocationProblems, creditDisplayStatus, settledPct } from '@/lib/finance/credits';
import { financeService, type SupplierCredit, type SupplierRefund } from '@/services/financeService';
import { todayIso } from '@/lib/expenses/expenseMeta';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { cur } from '@/lib/currency';

const r2 = (n: number) => Math.round(n * 100) / 100;

function useRefresh() {
  const qc = useQueryClient();
  return () => ['bills', 'supplier-credits', 'supplier-refunds', 'finance-reports', 'journalEntries', 'bank-accounts'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
}

/** Money the supplier paid back out of a supplier credit: Dr bank / cash · Cr payable. */
function SupplierRefundSheet({ credit, onClose }: { credit: SupplierCredit | null; onClose: () => void }) {
  const open = credit !== null;
  const refresh = useRefresh();
  const { data: bankRes } = useQuery({ queryKey: ['bank-accounts'], queryFn: () => financeService.getBankAccounts(), enabled: open });
  const banks: BankAccount[] = ((bankRes?.data ?? []) as BankAccount[]).filter((b) => b.isActive !== false);
  const left = credit?.remaining_amount ?? 0;
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [accountId, setAccountId] = useState('');
  const [method, setMethod] = useState('Bank transfer');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setAmount(left ? String(left) : '');
    setDate(todayIso());
    setReference('');
  }, [open, credit?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open && !accountId && banks.length) setAccountId(banks.find((b) => !b.is_cash)?.accountId ?? banks[0].accountId);
  }, [open, banks, accountId]);
  const value = r2(Number(amount) || 0);
  const bank = banks.find((b) => b.accountId === accountId);
  const problem = !(value > 0) ? 'Enter the amount received.' : value - left > 0.005 ? `Only ${formatMoney(left)} is left on this credit.` : !accountId ? 'Pick the account the money came into.' : null;

  const save = async () => {
    if (!credit || problem || saving) return;
    setSaving(true);
    try {
      const r = await financeService.recordSupplierRefund(credit.id, { amount: value, refund_date: date, account_id: accountId, payment_method: method, reference: reference.trim() || null });
      toast.success(`${r.ref_id} recorded: ${cur()} ${formatMoney(r.amount)} received from ${credit.supplier_name ?? 'the supplier'}`);
      refresh();
      onClose();
    } catch (err) {
      toast.error(apiError(err, 'The refund could not be recorded.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-[540px]">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">Money back from {credit?.supplier_name ?? 'the supplier'}</SheetTitle>
          <SheetDescription className="text-xs">{credit?.ref_id} has <span className="fin-num font-medium text-foreground">{cur()} {formatMoney(left)}</span> of credit left. Record what they paid back.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="sr-amount" className="text-[11px] text-muted-foreground">Amount received ({cur()})</Label>
              <Input id="sr-amount" type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="fin-num h-9 text-right text-sm" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="sr-date" className="text-[11px] text-muted-foreground">Date</Label>
              <Input id="sr-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 text-sm" />
            </div>
          </div>
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">Received into</p>
            <BankAccountPicker accounts={banks} value={accountId} onChange={setAccountId} idPrefix="sr" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Method</Label>
              <Select value={method} onValueChange={setMethod}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{['Bank transfer', 'Cheque', 'Cash', 'Card'].map((m) => <SelectItem key={m} value={m} className="text-xs">{m}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="sr-ref" className="text-[11px] text-muted-foreground">Reference</Label>
              <Input id="sr-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} placeholder="Transfer or cheque no." className="h-9 text-xs" />
            </div>
          </div>
          {value > 0 && (
            <JournalLinesTable variant="preview" lines={[{ account: { name: bank?.bank_name || (bank?.is_cash ? 'Cash' : 'Bank') }, debit: value, credit: 0 }, { account: { name: 'Accounts payable' }, debit: 0, credit: value }]} />
          )}
          {problem && amount !== '' && <p className={cn('text-[11px]', TONE_CLASSES.negative.fg)}>{problem}</p>}
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t p-4">
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={save} disabled={saving || Boolean(problem)}>
            {saving && <Loader2 className="size-3.5 animate-spin" />} Record money back
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/** Spread a supplier credit over that supplier's unpaid bills, oldest first. */
function ApplySupplierCreditSheet({ credit, onClose }: { credit: SupplierCredit | null; onClose: () => void }) {
  const open = credit !== null;
  const refresh = useRefresh();
  const { data: billsRes, isLoading } = useQuery({
    queryKey: ['bills', 'unpaid-for-credit', credit?.provider_id, credit?.supplier_name],
    queryFn: () => financeService.getBills({ status: 'unpaid' as any, ...(credit?.provider_id ? { provider_id: credit.provider_id } : {}), per_page: 200 }),
    enabled: open,
  });
  const rows = useMemo(() => {
    const all = ((billsRes?.data ?? []) as Bill[]).filter((b) => ['Approved', 'PartiallyPaid'].includes(b.status) && Number(b.balance_due) > 0.005);
    const same = credit?.provider_id ? all.filter((b) => b.providerId === credit.provider_id) : all.filter((b) => !b.providerId && (b.payee_name ?? '').trim().toLowerCase() === (credit?.supplier_name ?? '').trim().toLowerCase());
    return same.map((b) => ({ id: b.id, label: b.ref_id ?? 'Bill', sub: `${formatDate(b.bill_date)}${b.due_date ? ` · due ${formatDate(b.due_date)}` : ''}`, balance: Number(b.balance_due), date: String(b.due_date ?? b.bill_date) }));
  }, [billsRes, credit]);
  const pool = credit?.remaining_amount ?? 0;
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [date, setDate] = useState(todayIso());
  const [saving, setSaving] = useState(false);
  const auto = () => setAmounts(Object.fromEntries(Object.entries(allocateOldestFirst(rows, pool)).map(([k, v]) => [k, String(v)])));
  useEffect(() => {
    if (open) { setAmounts({}); setDate(todayIso()); }
  }, [open, credit?.id]);
  useEffect(() => {
    if (open && rows.length && !Object.keys(amounts).length) auto();
  }, [open, rows.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const num = Object.fromEntries(Object.entries(amounts).map(([k, v]) => [k, r2(Number(v) || 0)]));
  const used = r2(Object.values(num).reduce((t, v) => t + (v > 0 ? v : 0), 0));
  const problems = allocationProblems(rows, num, pool);
  const picked = rows.filter((r) => (num[r.id] ?? 0) > 0.005);

  const save = async () => {
    if (!credit || saving || problems.length || !picked.length) return;
    setSaving(true);
    let done = 0;
    try {
      for (const r of picked) {
        await financeService.applySupplierCredit(credit.id, { bill_id: r.id, amount: num[r.id], applied_date: date });
        done += 1;
      }
      toast.success(`${cur()} ${formatMoney(used)} of supplier credit used on ${done} bill${done === 1 ? '' : 's'}`);
      onClose();
    } catch (err) {
      toast.error(`${done ? `${done} saved, then: ` : ''}${apiError(err, 'The credit could not be used.')}`);
    } finally {
      refresh();
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-[540px]">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">Use {credit?.ref_id} on bills</SheetTitle>
          <SheetDescription className="text-xs">{credit?.supplier_name ?? 'This supplier'}'s unpaid bills. Oldest first is filled in.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <div className="space-y-2 rounded-xl border p-3">
            <div className="flex justify-between"><span className="text-muted-foreground">Credit available</span><span className="fin-num text-base font-semibold">{cur()} {formatMoney(pool)}</span></div>
            <Progress value={pool > 0 ? Math.min(100, (used / pool) * 100) : 0} className="h-1.5 bg-muted" />
            <div className="flex justify-between text-muted-foreground"><span>Using <span className="fin-num font-medium text-foreground">{formatMoney(used)}</span></span><span>Left after <span className="fin-num font-medium">{formatMoney(pool - used)}</span></span></div>
          </div>
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-muted-foreground">Unpaid bills</p>
            {rows.length > 0 && <button type="button" onClick={auto} className="flex items-center gap-1 text-[11px] font-medium hover:underline"><Sparkles className="size-3" /> Oldest first</button>}
          </div>
          {isLoading ? (
            <p className="flex items-center gap-1.5 text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Loading…</p>
          ) : rows.length === 0 ? (
            <p className="rounded-xl border border-dashed p-4 text-center text-muted-foreground">No unpaid bills from this supplier. Record the money back instead.</p>
          ) : (
            <ul className="divide-y divide-border/60 rounded-xl border">
              {rows.map((r) => (
                <li key={r.id} className={cn('grid grid-cols-[minmax(0,1fr)_auto_7.5rem] items-center gap-3 px-3 py-2', (num[r.id] ?? 0) > 0 && 'bg-muted/40')}>
                  <div className="min-w-0"><p className="font-medium text-foreground">{r.label}</p><p className="truncate text-[11px] text-muted-foreground">{r.sub}</p></div>
                  <span className="fin-num text-muted-foreground">{formatMoney(r.balance)}</span>
                  <Input type="number" inputMode="decimal" min="0" step="0.01" value={amounts[r.id] ?? ''} placeholder="0.00" onChange={(e) => setAmounts((a) => ({ ...a, [r.id]: e.target.value }))} aria-label={`Amount for ${r.label}`} className="fin-num h-8 text-right text-xs" />
                </li>
              ))}
            </ul>
          )}
          {rows.length > 0 && (
            <div className="space-y-1"><Label htmlFor="asc-date" className="text-[11px] text-muted-foreground">Date</Label><Input id="asc-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-8 w-40 text-xs" /></div>
          )}
          {problems.length > 0 && <ul className="space-y-1">{problems.map((p) => <li key={p} className={cn('flex items-start gap-1.5', TONE_CLASSES.negative.fg)}><AlertCircle className="mt-px size-3.5 shrink-0" /> {p}</li>)}</ul>}
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t p-4">
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={save} disabled={saving || !picked.length || problems.length > 0}>
            {saving && <Loader2 className="size-3.5 animate-spin" />} Use credit
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

type Action =
  | { kind: 'void-credit'; credit: SupplierCredit }
  | { kind: 'void-refund'; refund: SupplierRefund }
  | { kind: 'remove-use'; credit: SupplierCredit; use: SupplierCredit['applications'][number] }
  | null;

function ActionDialog({ action, onClose, onSwitch }: { action: Action; onClose: () => void; onSwitch: (a: Action) => void }) {
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const live = action?.kind === 'void-credit' ? action.credit.refunds.filter((r) => r.status === 'Issued') : [];
  const blocked = live.length > 0;
  const run = async () => {
    if (!action || busy || blocked) return;
    setBusy(true);
    try {
      if (action.kind === 'void-credit') await financeService.voidSupplierCredit(action.credit.id);
      else if (action.kind === 'void-refund') await financeService.voidSupplierRefund(action.refund.id);
      else await financeService.removeSupplierCreditApplication(action.use.id);
      toast.success('Done');
      refresh();
      onClose();
    } catch (err) {
      toast.error(apiError(err, 'That could not be done.'));
    } finally {
      setBusy(false);
    }
  };
  let title = '';
  let body: React.ReactNode = null;
  if (action?.kind === 'void-credit') {
    const c = action.credit;
    title = `Void ${c.ref_id ?? 'supplier credit'}?`;
    body = blocked ? (
      <p>Money back from the supplier is recorded on it ({live.map((r) => r.ref_id).join(', ')}). Void that first.</p>
    ) : (
      <ul className="list-disc space-y-1 pl-4">
        <li>Its entry is reversed: the cost and input VAT go back up, and so does what you owe.</li>
        {c.applications.length > 0 && <li>These bills owe again: {c.applications.map((a) => `${a.bill_ref ?? 'bill'} +${formatMoney(a.amount)}`).join(', ')}.</li>}
      </ul>
    );
  } else if (action?.kind === 'void-refund') {
    title = `Void ${action.refund.ref_id ?? 'refund'}?`;
    body = <p>Only if the money did not actually arrive. {cur()} {formatMoney(action.refund.amount)} comes back out of {action.refund.account_name ?? 'the bank'} and becomes supplier credit again.</p>;
  } else if (action?.kind === 'remove-use') {
    title = `Take the credit back off ${action.use.bill_ref ?? 'the bill'}?`;
    body = <p>{action.use.bill_ref ?? 'The bill'} will owe {cur()} {formatMoney(action.use.amount)} more; {action.credit.ref_id} gets that much credit back. Nothing posts.</p>;
  }
  return (
    <AlertDialog open={action !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base">{title}</AlertDialogTitle>
          <AlertDialogDescription asChild><div className="space-y-2 text-xs text-muted-foreground">{body}</div></AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} className="h-8 text-xs">Keep it</AlertDialogCancel>
          {blocked && live.length === 1 && <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => onSwitch({ kind: 'void-refund', refund: live[0] })}>Void {live[0].ref_id} first…</Button>}
          <Button size="sm" variant="destructive" className="h-8 gap-1.5 text-xs" disabled={busy || blocked} onClick={run}>
            {busy && <Loader2 className="size-3.5 animate-spin" />} {action?.kind === 'remove-use' ? 'Take it back' : 'Void'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Sheets + confirmations for supplier credits, shared by the bill page and the list. Render `sheets` once. */
export function useSupplierCreditWorkflow() {
  const [refundFor, setRefundFor] = useState<SupplierCredit | null>(null);
  const [applyFor, setApplyFor] = useState<SupplierCredit | null>(null);
  const [action, setAction] = useState<Action>(null);
  return {
    refund: setRefundFor,
    useOnBills: setApplyFor,
    voidCredit: (credit: SupplierCredit) => setAction({ kind: 'void-credit', credit }),
    voidRefund: (refund: SupplierRefund) => setAction({ kind: 'void-refund', refund }),
    removeUse: (credit: SupplierCredit, use: SupplierCredit['applications'][number]) => setAction({ kind: 'remove-use', credit, use }),
    sheets: (
      <>
        <SupplierRefundSheet credit={refundFor} onClose={() => setRefundFor(null)} />
        <ApplySupplierCreditSheet credit={applyFor} onClose={() => setApplyFor(null)} />
        <ActionDialog action={action} onClose={() => setAction(null)} onSwitch={setAction} />
      </>
    ),
  };
}
export type SupplierCreditWorkflow = ReturnType<typeof useSupplierCreditWorkflow>;

/** Supplier credits as rows: status, settled bar, uses and money back, each with its menu. */
export function SupplierCreditList({ credits, billId, flow, showBill = false }: { credits: SupplierCredit[]; billId?: string; flow: SupplierCreditWorkflow; showBill?: boolean }) {
  if (!credits.length) return null;
  return (
    <ul className="divide-y divide-border/60 rounded-xl border bg-card">
      {credits.map((c) => {
        const voided = c.status === 'Void';
        const left = c.remaining_amount > 0.005;
        return (
          <li key={c.id} className={cn('space-y-2 px-3 py-2.5 text-xs', voided && 'text-muted-foreground')}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="fin-num font-semibold text-foreground">{c.ref_id}</span>
                  <StatusChip status={creditDisplayStatus(c)} />
                  <span className="text-muted-foreground">{formatDate(c.credit_date)}</span>
                  {(showBill || c.bill_id !== billId) && <span className="text-muted-foreground">· {c.supplier_name ?? ''} · on <Link to={`/finance/bills/${c.bill_id}`} className="hover:text-foreground hover:underline">{c.bill_ref}</Link></span>}
                </div>
                <p className="truncate text-[11px] text-muted-foreground" title={c.lines.map((l) => l.description).join(', ')}>{c.reason}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <span className={cn('fin-num font-semibold', voided ? 'line-through' : 'text-foreground')}>−{formatMoney(c.total_amount)}</span>
                {!voided && (
                  <RowMenu
                    label={`Actions for ${c.ref_id ?? 'supplier credit'}`}
                    items={[
                      ...(left ? [{ label: `Money back ${formatMoney(c.remaining_amount)}…`, icon: Banknote, onClick: () => flow.refund(c) }, { label: 'Use on bills…', icon: ArrowRightLeft, onClick: () => flow.useOnBills(c) }] : []),
                      { label: 'Void supplier credit…', icon: XCircle, onClick: () => flow.voidCredit(c), danger: true },
                    ]}
                  />
                )}
              </div>
            </div>
            {!voided && (
              <div className="flex items-center gap-3">
                <Progress value={settledPct(c)} className="h-1.5 flex-1 bg-muted" />
                <span className="shrink-0 text-[11px] text-muted-foreground">{left ? <>Credit left <span className={cn('fin-num font-semibold', TONE_CLASSES.info.fg)}>{formatMoney(c.remaining_amount)}</span></> : 'Fully settled'}</span>
              </div>
            )}
            {!voided && (c.applications.length > 0 || c.refunds.length > 0) && (
              <ul className="space-y-0.5 text-[11px]">
                {c.applications.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground"><ArrowRightLeft className="size-3 shrink-0" /><span className="truncate">Taken off {a.bill_id === billId ? <span className="text-foreground">this bill</span> : <Link to={`/finance/bills/${a.bill_id}`} className="text-foreground hover:underline">{a.bill_ref}</Link>} · {formatDate(a.applied_date)}</span></span>
                    <span className="flex items-center gap-1"><span className="fin-num text-foreground">{formatMoney(a.amount)}</span><RowMenu label="Actions for this use" items={[{ label: 'Take credit back…', icon: Undo2, onClick: () => flow.removeUse(c, a), danger: true }]} /></span>
                  </li>
                ))}
                {c.refunds.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2">
                    <span className={cn('flex min-w-0 items-center gap-1.5 text-muted-foreground', r.status === 'Void' && 'line-through opacity-60')}><Banknote className="size-3 shrink-0" /><span className="truncate">{r.ref_id} received · {formatDate(r.refund_date)}{r.account_name ? ` · ${r.account_name}` : ''}{r.reference ? ` · ${r.reference}` : ''}</span></span>
                    <span className="flex items-center gap-1"><span className={cn('fin-num text-foreground', r.status === 'Void' && 'line-through opacity-60')}>{formatMoney(r.amount)}</span>{r.status === 'Issued' && <RowMenu label={`Actions for ${r.ref_id}`} items={[{ label: 'Void…', icon: XCircle, onClick: () => flow.voidRefund(r), danger: true }]} />}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
