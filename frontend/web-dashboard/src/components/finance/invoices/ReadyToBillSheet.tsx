import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from 'lucide-react';

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { PartyAvatar } from '@/components/finance/ageing/PartyAvatar';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { financeService, type UnbilledCustomer, type UnbilledTrips } from '@/services/financeService';
import { ALL_MONTHS, billMonths, defaultMonth, periodNote, pickGroups, type BillKind } from '@/lib/finance/billPeriod';
import { BillPeriodPicker } from './BillPeriodPicker';
import { InvoiceTripSheetButton } from './InvoiceTripSheetButton';
import { dueDateFor } from '@/lib/finance/invoices';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { cur } from '@/lib/currency';

const DEFAULT_VAT = 15;

interface Result {
  customer: UnbilledCustomer;
  ok: boolean;
  invoiceId?: string;
  ref?: string;
  error?: string;
}

/**
 * Bill a month: choose the month, monthly or extra trips, and the customers. Makes one draft invoice
 * per customer, due date from their payment terms, with the Excel to send them right there.
 */
export function ReadyToBillSheet({
  open,
  onOpenChange,
  unbilled,
  today,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  unbilled: UnbilledTrips | undefined;
  today: string;
  /** Show the new drafts (switches the list to the Drafts tab). */
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(ALL_MONTHS);
  const [kind, setKind] = useState<BillKind>('all');
  const [search, setSearch] = useState('');
  const months = useMemo(() => billMonths((unbilled?.customers ?? []).flatMap((c) => c.groups)), [unbilled]);
  // Each customer with only the trips of the chosen month and kind
  const inPeriod = useMemo(
    () => (unbilled?.customers ?? []).map((c) => { const g = pickGroups(c.groups, month, kind); return { ...c, trip_ids: g.trip_ids, amount: g.amount, missing_amount: g.missing }; }),
    [unbilled, month, kind],
  );
  const billable = useMemo(() => inPeriod.filter((c) => c.trip_ids.length > 0).sort((a, b) => b.amount - a.amount), [inPeriod]);
  const missing = inPeriod.reduce((n, c) => n + c.missing_amount, 0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [invoiceDate, setInvoiceDate] = useState(today);
  const [vat, setVat] = useState(DEFAULT_VAT);
  const [running, setRunning] = useState<number | null>(null);
  const [results, setResults] = useState<Result[] | null>(null);

  useEffect(() => {
    if (!open) return;
    setMonth(defaultMonth(months, today));
    setKind('all');
    setSearch('');
    setSelected(new Set());
    setInvoiceDate(today);
    setVat(DEFAULT_VAT);
    setResults(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const shown = billable.filter((c) => c.customer_name.toLowerCase().includes(search.trim().toLowerCase()));
  const allShown = shown.length > 0 && shown.every((c) => selected.has(c.customer_id));
  const chosen = billable.filter((c) => selected.has(c.customer_id));
  const trips = chosen.reduce((n, c) => n + c.trip_ids.length, 0);
  const amount = chosen.reduce((n, c) => n + c.amount, 0);

  const create = async () => {
    const out: Result[] = [];
    for (let i = 0; i < chosen.length; i++) {
      setRunning(i);
      const c = chosen[i];
      try {
        const res = await financeService.createDraftInvoice({
          customerId: c.customer_id,
          invoice_date: invoiceDate,
          due_date: dueDateFor(invoiceDate, c.payment_terms),
          tax_rate: vat,
          tripIds: c.trip_ids,
          ...(periodNote(month, kind) ? { notes: periodNote(month, kind) as string } : {}),
        });
        out.push({ customer: c, ok: true, invoiceId: res.data?.id, ref: res.data?.ref_id });
      } catch (err: any) {
        out.push({ customer: c, ok: false, error: err?.response?.data?.error?.message || 'Could not create the draft' });
      }
    }
    setRunning(null);
    setResults(out);
    queryClient.invalidateQueries({ queryKey: ['invoices'] });
    queryClient.invalidateQueries({ queryKey: ['trips'] });
  };

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <Sheet open={open} onOpenChange={(o) => running === null && onOpenChange(o)}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
        <SheetHeader className="border-b p-5">
          <SheetTitle className="text-base">Bill a month</SheetTitle>
          <SheetDescription className="text-xs">Choose the month and the customers. Each gets one draft invoice, ready to send as Excel.</SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {results ? (
            <div className="space-y-2">
              <p className="text-sm font-medium">
                {results.filter((r) => r.ok).length} of {results.length} drafts created
              </p>
              {results.map((r) => (
                <div key={r.customer.customer_id} className="flex items-center justify-between gap-3 rounded-lg border p-2.5 text-xs">
                  <span className="flex min-w-0 items-center gap-2">
                    {r.ok ? <CheckCircle2 className={cn('size-4 shrink-0', TONE_CLASSES.positive.fg)} /> : <XCircle className={cn('size-4 shrink-0', TONE_CLASSES.negative.fg)} />}
                    <span className="truncate font-medium">{r.customer.customer_name}</span>
                    {r.error && <span className={TONE_CLASSES.negative.fg}>{r.error}</span>}
                  </span>
                  {r.invoiceId && (
                    <span className="flex shrink-0 items-center gap-3">
                      <InvoiceTripSheetButton invoiceId={r.invoiceId} customerId={r.customer.customer_id} customerName={r.customer.customer_name} compact />
                      <Link to={`/finance/invoices?invoice=${r.invoiceId}`} onClick={() => onOpenChange(false)} className="font-medium hover:underline">{r.ref} →</Link>
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <>
              <BillPeriodPicker months={months} month={month} kind={kind} onMonth={setMonth} onKind={setKind} />

              {missing > 0 && (
                <Alert>
                  <AlertTriangle className="size-4" />
                  <AlertDescription className="text-xs">
                    {missing} completed trip{missing === 1 ? ' has' : 's have'} no billing amount and can't be invoiced
                    until one is set on the trip.
                  </AlertDescription>
                </Alert>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="rtb-date" className="text-xs">Invoice date</Label>
                  <Input id="rtb-date" type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className="h-9 text-xs" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rtb-vat" className="text-xs">VAT %</Label>
                  <Input id="rtb-vat" type="number" min={0} max={100} value={vat} onChange={(e) => setVat(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} className="h-9 text-xs" />
                </div>
              </div>

              <div className="divide-y rounded-lg border">
                {billable.length > 1 && (
                  <div className="flex items-center gap-3 px-3 py-2">
                    <Checkbox
                      checked={allShown}
                      disabled={!shown.length}
                      onCheckedChange={(v) => setSelected((prev) => { const next = new Set(prev); shown.forEach((c) => (v === true ? next.add(c.customer_id) : next.delete(c.customer_id))); return next; })}
                      aria-label="Choose every customer shown"
                    />
                    <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customers…" aria-label="Search customers" className="h-8 text-xs" />
                  </div>
                )}
                {billable.length === 0 && (
                  <p className="p-6 text-center text-xs text-muted-foreground">
                    {months.length ? 'No completed trips to bill for this choice. Try another month, or Both.' : 'Every completed trip is already on an invoice.'}
                  </p>
                )}
                {billable.length > 0 && shown.length === 0 && <p className="p-6 text-center text-xs text-muted-foreground">No customer matches.</p>}
                {shown.map((c) => (
                  <label key={c.customer_id} className="flex cursor-pointer items-center gap-3 p-3 text-xs hover:bg-muted/40">
                    <Checkbox checked={selected.has(c.customer_id)} onCheckedChange={(v) => toggle(c.customer_id, v === true)} />
                    <PartyAvatar name={c.customer_name} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-foreground">{c.customer_name}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {c.trip_ids.length} trip{c.trip_ids.length === 1 ? '' : 's'} · due {formatDate(dueDateFor(invoiceDate, c.payment_terms))}
                        {c.payment_terms ? ` (${c.payment_terms})` : ' (30 days)'}
                      </span>
                    </span>
                    <span className="fin-num font-medium text-foreground">{formatMoney(c.amount)}</span>
                  </label>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">Amounts are before VAT. A draft can still be changed. Deleting it frees its trips.</p>
            </>
          )}
        </div>

        <SheetFooter className="flex-row justify-end gap-2 border-t p-4 sm:pr-20">
          {results ? (
            <>
            <Button variant="outline" onClick={() => { setResults(null); setSelected(new Set()); }}>Bill another</Button>
            <Button
              onClick={() => {
                onOpenChange(false);
                onDone();
              }}
            >
              Review drafts
            </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={running !== null}>Cancel</Button>
              <Button onClick={create} disabled={chosen.length === 0 || running !== null || !invoiceDate} className="bg-brand text-white hover:bg-brand-hover">
                {running !== null ? (
                  <>
                    <Loader2 className="mr-1 size-4 animate-spin" /> {running + 1} of {chosen.length}
                  </>
                ) : (
                  chosen.length === 0 ? 'Choose a customer' : `Create ${chosen.length} draft${chosen.length === 1 ? '' : 's'} · ${trips} trip${trips === 1 ? '' : 's'} · ${cur()} ${formatMoney(amount)}`
                )}
              </Button>
            </>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
