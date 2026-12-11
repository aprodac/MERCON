import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Loader2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import type { Invoice } from '@mercon/shared-types';

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Chip } from '@/components/ui/chip';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { financeService, type CreditNote } from '@/services/financeService';
import { todayIso } from '@/lib/expenses/expenseMeta';
import { allocateOldestFirst, allocationProblems } from '@/lib/finance/credits';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { apiError, useCreditRefresh } from './useCreditRefresh';
import { cur } from '@/lib/currency';

const r2 = (n: number) => Math.round(n * 100) / 100;

interface Row {
  id: string;
  label: string;
  sub: string;
  /** What this row can take: an invoice's balance, or a note's credit left. */
  balance: number;
  date: string;
  overdue?: boolean;
}

/**
 * Use customer credit on open invoices of the same customer (Zoho "Apply credits"). From a credit
 * note: spread its credit over several invoices, oldest first. From an invoice: take what it owes
 * from one or more credit notes. No journal entry — the note already credited the receivable.
 */
export function ApplyCreditSheet({
  target,
  onOpenChange,
}: {
  target: { note: CreditNote } | { invoice: Invoice } | null;
  onOpenChange: (open: boolean) => void;
}) {
  const open = target !== null;
  const fromNote = target && 'note' in target ? target.note : null;
  const fromInvoice = target && 'invoice' in target ? target.invoice : null;
  const customerId = fromNote?.customer_id ?? fromInvoice?.customerId ?? '';
  const refresh = useCreditRefresh();
  const today = todayIso();

  const { data: invoicesRes, isLoading: loadingInvoices } = useQuery({
    queryKey: ['invoices', 'unpaid', customerId],
    queryFn: () => financeService.getInvoices({ customer_id: customerId, status: 'unpaid', per_page: 200 }),
    enabled: open && Boolean(fromNote) && Boolean(customerId),
  });
  const { data: notes, isLoading: loadingNotes } = useQuery({
    queryKey: ['credit-notes', 'open', customerId],
    queryFn: () => financeService.getCreditNotes({ customer_id: customerId, open_credit: 1 }),
    enabled: open && Boolean(fromInvoice) && Boolean(customerId),
  });

  const rows: Row[] = useMemo(() => {
    if (fromNote) {
      return ((invoicesRes?.data ?? []) as Invoice[])
        .filter((i) => Number(i.balance_due) > 0.005)
        .map((i) => {
          const due = (i.due_date ?? i.invoice_date) as string;
          const overdue = Boolean(i.due_date) && String(i.due_date).slice(0, 10) < today;
          return { id: i.id, label: i.ref_id ?? 'Invoice', sub: `${formatDate(i.invoice_date)}${i.due_date ? ` · due ${formatDate(i.due_date)}` : ''}`, balance: Number(i.balance_due), date: String(due), overdue };
        });
    }
    return (notes ?? []).map((n) => ({ id: n.id, label: n.ref_id ?? 'Credit note', sub: `${formatDate(n.credit_date)} · ${n.reason}${n.invoice_ref ? ` · from ${n.invoice_ref}` : ''}`, balance: Number(n.remaining_amount), date: n.credit_date }));
  }, [fromNote, invoicesRes, notes, today]);

  /** The pool being spread: the note's credit, or what the invoice owes. */
  const pool = fromNote ? Number(fromNote.remaining_amount) : Number(fromInvoice?.balance_due ?? 0);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [date, setDate] = useState(today);
  const [saving, setSaving] = useState(false);

  const autoAllocate = () => {
    const a = allocateOldestFirst(rows.map((r) => ({ id: r.id, balance: r.balance, date: r.date })), pool);
    setAmounts(Object.fromEntries(Object.entries(a).map(([k, v]) => [k, String(v)])));
  };
  useEffect(() => {
    if (!open) return;
    setAmounts({});
    setDate(today);
  }, [open, fromNote?.id, fromInvoice?.id, today]);
  // Pre-fill oldest first once the rows arrive
  useEffect(() => {
    if (open && rows.length && Object.keys(amounts).length === 0) autoAllocate();
  }, [open, rows.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const numeric = Object.fromEntries(Object.entries(amounts).map(([k, v]) => [k, r2(Number(v) || 0)]));
  const used = r2(Object.values(numeric).reduce((t, v) => t + (v > 0 ? v : 0), 0));
  const left = r2(pool - used);
  const problems = allocationProblems(rows, numeric, pool);
  const picked = rows.filter((r) => (numeric[r.id] ?? 0) > 0.005);

  const save = async () => {
    if (!target || saving || problems.length || !picked.length) return;
    setSaving(true);
    let done = 0;
    try {
      for (const r of picked) {
        const noteId = fromNote ? fromNote.id : r.id;
        const invoiceId = fromNote ? r.id : fromInvoice!.id;
        await financeService.applyCreditNote(noteId, { invoice_id: invoiceId, amount: numeric[r.id], applied_date: date });
        done += 1;
      }
      toast.success(`${cur()} ${formatMoney(used)} of credit used${fromNote ? ` on ${done} invoice${done === 1 ? '' : 's'}` : ` on ${fromInvoice?.ref_id ?? 'the invoice'}`}`);
      onOpenChange(false);
    } catch (err) {
      toast.error(`${done ? `${done} saved, then: ` : ''}${apiError(err, 'The credit could not be used.')}`);
    } finally {
      refresh();
      setSaving(false);
    }
  };

  const loading = fromNote ? loadingInvoices : loadingNotes;
  const poolLabel = fromNote ? 'Credit available' : `${fromInvoice?.ref_id ?? 'Invoice'} owes`;
  return (
    <Sheet open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-[560px]">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">{fromNote ? `Use ${fromNote.ref_id ?? 'credit'} on invoices` : `Use credit on ${fromInvoice?.ref_id ?? 'this invoice'}`}</SheetTitle>
          <SheetDescription className="text-xs">
            {fromNote ? `${fromNote.customer_name ?? 'This customer'}'s unpaid invoices. Oldest first is filled in — change any amount.` : 'Credit notes of this customer with credit left. Oldest first is filled in.'}
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <div className="space-y-2 rounded-xl border p-3">
            <div className="flex items-baseline justify-between">
              <span className="text-muted-foreground">{poolLabel}</span>
              <span className="fin-num text-base font-semibold">{cur()} {formatMoney(pool)}</span>
            </div>
            <Progress value={pool > 0 ? Math.min(100, (used / pool) * 100) : 0} className="h-1.5 bg-muted" />
            <div className="flex justify-between text-muted-foreground">
              <span>Using <span className="fin-num font-medium text-foreground">{formatMoney(used)}</span></span>
              <span className={cn(left < -0.005 && TONE_CLASSES.negative.fg)}>
                {fromNote ? 'Credit left after' : 'Still owed after'} <span className="fin-num font-medium">{formatMoney(left)}</span>
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-muted-foreground">{fromNote ? 'Unpaid invoices' : 'Credit notes with credit left'}</p>
              {rows.length > 0 && (
                <div className="flex items-center gap-2">
                  <button type="button" onClick={autoAllocate} className="flex items-center gap-1 text-[11px] font-medium text-foreground hover:underline">
                    <Sparkles className="size-3" /> Oldest first
                  </button>
                  <button type="button" onClick={() => setAmounts({})} className="text-[11px] text-muted-foreground hover:text-foreground">Clear</button>
                </div>
              )}
            </div>
            {loading ? (
              <p className="flex items-center gap-1.5 text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Loading…</p>
            ) : rows.length === 0 ? (
              <p className="rounded-xl border border-dashed p-4 text-center text-muted-foreground">
                {fromNote ? 'This customer has no unpaid invoices. Refund the credit instead.' : 'This customer has no unused credit.'}
              </p>
            ) : (
              <ul className="divide-y divide-border/60 rounded-xl border">
                {rows.map((r) => {
                  const v = numeric[r.id] ?? 0;
                  return (
                    <li key={r.id} className={cn('grid grid-cols-[minmax(0,1fr)_auto_7.5rem] items-center gap-3 px-3 py-2', v > 0.005 && 'bg-muted/40')}>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-medium text-foreground">
                          {r.label}
                          {r.overdue && <Chip tone="negative" size="sm">Overdue</Chip>}
                        </div>
                        <p className="truncate text-[11px] text-muted-foreground" title={r.sub}>{r.sub}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAmounts((a) => ({ ...a, [r.id]: String(r2(Math.min(r.balance, Math.max(0, left + v)))) }))}
                        className="fin-num text-right text-muted-foreground hover:text-foreground"
                        title="Use the most that fits"
                      >
                        {formatMoney(r.balance)}
                      </button>
                      <Input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={amounts[r.id] ?? ''}
                        placeholder="0.00"
                        onChange={(e) => setAmounts((a) => ({ ...a, [r.id]: e.target.value }))}
                        aria-label={`Amount for ${r.label}`}
                        className="fin-num h-8 text-right text-xs"
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {rows.length > 0 && (
            <div className="flex items-end gap-3">
              <div className="space-y-1">
                <Label htmlFor="ac-date" className="text-[11px] text-muted-foreground">Date</Label>
                <Input id="ac-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-8 w-40 text-xs" />
              </div>
              <p className="pb-1.5 text-[11px] text-muted-foreground">No journal entry — the credit note already reduced the receivable.</p>
            </div>
          )}

          {problems.length > 0 && (
            <ul className="space-y-1">
              {problems.map((p) => (
                <li key={p} className={cn('flex items-start gap-1.5', TONE_CLASSES.negative.fg)}><AlertCircle className="mt-px size-3.5 shrink-0" /> {p}</li>
              ))}
            </ul>
          )}
        </div>

        <SheetFooter className="flex-row items-center justify-between gap-2 border-t p-4">
          <span className="text-[11px] text-muted-foreground">{picked.length ? `${picked.length} ${fromNote ? 'invoice' : 'credit note'}${picked.length === 1 ? '' : 's'} · ${cur()} ${formatMoney(used)}` : 'Nothing picked yet'}</span>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
            <Button type="button" size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={save} disabled={saving || !picked.length || problems.length > 0}>
              {saving && <Loader2 className="size-3.5 animate-spin" />} Use credit
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
