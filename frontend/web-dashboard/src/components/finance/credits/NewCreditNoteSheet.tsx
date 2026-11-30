import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Search } from 'lucide-react';
import type { Invoice } from '@mercon/shared-types';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { StatusChip } from '@/lib/finance/chips';
import { financeService } from '@/services/financeService';
import { formatDate, formatMoney } from '@/lib/finance/format';

const CREDITABLE = new Set(['Issued', 'PartiallyPaid', 'Paid']);

/**
 * Start a credit note from the Credit notes page: find the invoice (number or customer), then the
 * usual credit note sheet opens for it. A credit note always belongs to an invoice.
 */
export function NewCreditNoteSheet({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; onPick: (invoice: Invoice) => void }) {
  const [q, setQ] = useState('');
  const { data, isFetching } = useQuery({
    queryKey: ['invoices', 'credit-picker', q],
    queryFn: () => financeService.getInvoices({ search: q.trim() || undefined, status: 'all', sort: 'date_desc', per_page: 30 }),
    enabled: open,
  });
  const rows = ((data?.data ?? []) as Invoice[]).filter((i) => CREDITABLE.has(i.status));

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-[520px]">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">New credit note</SheetTitle>
          <SheetDescription className="text-xs">Which invoice is it for? Issued, part-paid and paid invoices can be credited.</SheetDescription>
        </SheetHeader>
        <div className="space-y-3 p-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Invoice number or customer" className="h-9 pl-8 text-sm" />
            {isFetching && <Loader2 className="absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />}
          </div>
        </div>
        <ul className="min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto border-t text-xs">
          {rows.map((i) => (
            <li key={i.id}>
              <button type="button" onClick={() => onPick(i)} className="flex w-full items-center justify-between gap-3 px-5 py-2.5 text-left hover:bg-muted/50">
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5">
                    <span className="fin-num font-semibold text-foreground">{i.ref_id}</span>
                    <StatusChip status={i.status} />
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">{i.customer?.name ?? '—'} · {formatDate(i.invoice_date)}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="fin-num block font-medium text-foreground">{formatMoney(i.total_amount)}</span>
                  <span className="block text-[11px] text-muted-foreground">{Number(i.balance_due) > 0.005 ? `owes ${formatMoney(i.balance_due)}` : 'paid'}</span>
                </span>
              </button>
            </li>
          ))}
          {!isFetching && rows.length === 0 && <li className="p-6 text-center text-muted-foreground">No issued or paid invoices match.</li>}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
