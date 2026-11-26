import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FileText, ReceiptText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatInDeploymentTz } from '@/lib/datetime';
import { jobOrderService, type JobOrder, type JobOrderInvoiceRef } from '@/services/jobOrderService';
import { apiError, sar } from './orderUi';

const INVOICE_STATUS: Record<string, { label: string; tone: string }> = {
  Draft: { label: 'Draft', tone: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
  Issued: { label: 'Issued', tone: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300' },
  PartiallyPaid: { label: 'Part paid', tone: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300' },
  Paid: { label: 'Paid', tone: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' },
};

/** "INV-0004 · Draft" — links to the invoice. */
export function InvoiceBadge({ invoice }: { invoice: JobOrderInvoiceRef }) {
  const st = INVOICE_STATUS[invoice.status] ?? INVOICE_STATUS.Draft;
  return (
    <Link to={`/finance/invoices/${invoice.id}`} onClick={(e) => e.stopPropagation()}
      className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap hover:underline', st.tone)}>
      <FileText className="h-3 w-3" aria-hidden />{invoice.ref_id ?? 'Invoice'} · {st.label}
    </Link>
  );
}

/**
 * Billing for a job order: what is done and not billed yet, one button to bill it (a draft
 * invoice linked to the order, or added to its draft), and the invoices holding its work.
 */
export default function BillingPanel({ order, tz, onChange }: { order: JobOrder; tz: string; onChange: (o: JobOrder) => void }) {
  const navigate = useNavigate();
  const [vat, setVat] = useState<15 | 0>(15);
  const b = order.billing;
  const draft = b.draft_invoice;
  const make = useMutation({
    mutationFn: () => jobOrderService.invoice(order.id, draft ? {} : { tax_rate: vat }),
    onSuccess: (res) => {
      onChange(res.data);
      const added = res.added.trips + res.added.work;
      const ref = res.invoice.ref_id ?? 'the invoice';
      if (!res.invoice.updated) toast.success(`${ref} made as a draft: ${res.invoice.lines} line${res.invoice.lines === 1 ? '' : 's'}, ${sar(res.invoice.total_amount)}. Check it, then issue it.`);
      else if (added) toast.success(`${added} added to ${ref} (now ${sar(res.invoice.total_amount)}).`);
      else toast.info(`${ref} is already up to date.`);
      if (res.no_price.length) toast.warning(`${res.no_price.join(', ')} not billed: no price on the trip.`);
    },
    onError: (err) => toast.error(apiError(err, 'Could not make the invoice')),
  });

  const canBill = order.stored_status !== 'Draft' && b.to_bill_count > 0;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className={cn('rounded-xl border bg-white dark:bg-slate-900 px-4 py-3', canBill ? 'border-brand/50' : 'border-slate-200 dark:border-slate-800')}>
          <div className="text-xs font-semibold text-slate-500">Ready to bill</div>
          <div className="text-xl font-extrabold tabular-nums">{sar(b.to_bill_amount)}</div>
          <div className="text-[11px] text-slate-500">
            {b.to_bill_count} item{b.to_bill_count === 1 ? '' : 's'} done and not on an invoice · before VAT
            {b.no_price_count ? ` · ${b.no_price_count} trip${b.no_price_count === 1 ? '' : 's'} with no price` : ''}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
          <div className="text-xs font-semibold text-slate-500">Invoiced</div>
          <div className="text-xl font-extrabold tabular-nums">{sar(b.invoiced_amount)}</div>
          <div className="text-[11px] text-slate-500">Issued invoices, with VAT</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
          <div className="text-xs font-semibold text-slate-500">Still owed</div>
          <div className={cn('text-xl font-extrabold tabular-nums', b.outstanding > 0 && 'text-amber-700 dark:text-amber-300')}>{sar(b.outstanding)}</div>
          <div className="text-[11px] text-slate-500">Not yet paid on issued invoices</div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center gap-3">
        <ReceiptText className="h-5 w-5 text-brand" aria-hidden />
        <div className="flex-1 min-w-[220px] text-sm">
          {order.stored_status === 'Draft' ? 'Confirm the order first; finished work is billed from here.'
            : !canBill ? (b.invoices.length ? 'Everything done so far is on an invoice.' : 'Nothing to bill yet: trips must be completed and equipment / crews marked done.')
              : draft ? <>Add the {b.to_bill_count} new item{b.to_bill_count === 1 ? '' : 's'} to draft <b>{draft.ref_id}</b>.</>
                : <>Bill the {b.to_bill_count} finished item{b.to_bill_count === 1 ? '' : 's'} on one invoice to {order.customer.name}{order.customer_reference ? <>, PO <b className="font-mono">{order.customer_reference}</b></> : ''}.</>}
        </div>
        {canBill && !draft && (
          <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-xs" role="group" aria-label="VAT">
            {([15, 0] as const).map((v) => (
              <button key={v} type="button" aria-pressed={vat === v} onClick={() => setVat(v)}
                className={cn('px-2.5 py-1.5 font-semibold', vat === v ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-600 dark:text-slate-300')}>
                VAT {v}%{v === 0 ? ' · zero-rated' : ''}
              </button>
            ))}
          </div>
        )}
        {canBill && (
          <Button className="gap-1.5" disabled={make.isPending} onClick={() => make.mutate()}>
            <ReceiptText className="h-4 w-4" /> {make.isPending ? 'Making…' : draft ? `Add to ${draft.ref_id}` : 'Make draft invoice'}
          </Button>
        )}
        {draft && <Button variant="outline" onClick={() => navigate(`/finance/invoices/${draft.id}`)}>Open {draft.ref_id}</Button>}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <th className="px-3 py-2.5 font-bold">Invoice</th>
              <th className="px-3 py-2.5 font-bold">Date</th>
              <th className="px-3 py-2.5 font-bold text-right">Total</th>
              <th className="px-3 py-2.5 font-bold text-right">Still owed</th>
            </tr>
          </thead>
          <tbody>
            {!b.invoices.length && <tr><td colSpan={4} className="px-3 py-6 text-center text-slate-500">No invoices for this order yet.</td></tr>}
            {b.invoices.map((i) => (
              <tr key={i.id} className="border-b border-slate-100 dark:border-slate-800">
                <td className="px-3 py-2.5"><InvoiceBadge invoice={i} /></td>
                <td className="px-3 py-2.5 tabular-nums">{formatInDeploymentTz(i.invoice_date, tz, 'dd MMM yyyy')}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{sar(i.total_amount)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{i.status === 'Draft' ? '—' : sar(i.balance_due)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        Trips are billed at their price, as on every invoice (add extra charges on the invoice). Equipment and crews are billed for the hours or days recorded when they were finished. Issue, send to ZATCA and take payments on the invoice itself.
      </p>
    </div>
  );
}
