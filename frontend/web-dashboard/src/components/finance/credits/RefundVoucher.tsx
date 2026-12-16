import { useQuery } from '@tanstack/react-query';
import { Printer, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { settingsService } from '@/services/settingsService';
import type { CustomerRefund } from '@/services/financeService';
import { amountInWords, formatDate, formatMoney } from '@/lib/finance/format';
import { appCurrency, cur } from '@/lib/currency';

/**
 * Payment voucher for a customer refund: what was paid back, to whom, from which account, against
 * which credit note — for the file and the customer's signature. Prints the voucher only.
 */
export function RefundVoucher({ refund, onClose }: { refund: CustomerRefund | null; onClose: () => void }) {
  const { data: company } = useQuery({ queryKey: ['settings', 'public'], queryFn: () => settingsService.getPublic(), enabled: refund !== null });
  if (!refund) return null;
  const voided = refund.status === 'Void';
  const rows: [string, React.ReactNode][] = [
    ['Paid to', refund.customer_name ?? '—'],
    ['Date', formatDate(refund.refund_date)],
    ['Paid from', refund.account_name ?? '—'],
    ['Method', refund.payment_method ?? '—'],
    ['Reference', refund.reference ?? '—'],
    ['Against', `Credit note ${refund.credit_note_ref ?? ''}${refund.invoice_ref ? ` · invoice ${refund.invoice_ref}` : ''}`],
  ];

  return (
    <div className="refund-voucher fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm print:static print:block print:bg-transparent print:p-0" role="dialog" aria-modal="true" aria-label={`Refund voucher ${refund.ref_id ?? ''}`}>
      <style>{`@media print { body * { visibility: hidden; } .refund-voucher, .refund-voucher * { visibility: visible; } .refund-voucher { position: absolute; inset: 0; } }`}</style>
      <div className="w-full max-w-2xl space-y-4 rounded-xl border bg-card p-6 shadow-md print:max-w-none print:border-0 print:p-0 print:shadow-none">
        <div className="flex items-center justify-between border-b pb-3 print:hidden">
          <p className="text-sm font-semibold">Refund voucher</p>
          <div className="flex items-center gap-2">
            <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={() => window.print()}>
              <Printer className="size-3.5" /> Print
            </Button>
            <Button size="icon" variant="ghost" className="size-8" onClick={onClose} aria-label="Close">
              <X className="size-4" />
            </Button>
          </div>
        </div>

        <div className="relative space-y-5 text-sm text-foreground print:text-black">
          {voided && (
            <span className="pointer-events-none absolute right-6 top-24 -rotate-12 rounded-md border-2 border-destructive px-3 py-1 text-2xl font-bold tracking-widest text-destructive opacity-60">VOID</span>
          )}
          <div className="flex items-start justify-between gap-4 border-b-2 border-foreground/80 pb-3">
            <div>
              <p className="text-lg font-bold">{company?.companyLegalName || company?.appName || ''}</p>
              {company?.vatNumber && <p className="text-xs text-muted-foreground">VAT No. {company.vatNumber}</p>}
              {company?.crNumber && <p className="text-xs text-muted-foreground">CR No. {company.crNumber}</p>}
            </div>
            <div className="text-right">
              <p className="text-base font-bold tracking-wide">PAYMENT VOUCHER · REFUND</p>
              <p className="fin-num text-xs">No. {refund.ref_id}</p>
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs">
            {rows.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 border-b border-border/60 py-1">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="text-right font-medium">{v}</dd>
              </div>
            ))}
          </dl>

          <div className="rounded-xl border p-4">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Amount refunded</p>
            <p className="fin-num text-2xl font-semibold">{cur()} {formatMoney(refund.amount)}</p>
            <p className="text-xs text-muted-foreground">{amountInWords(refund.amount, appCurrency())}</p>
          </div>

          {refund.notes && <p className="text-xs"><span className="text-muted-foreground">Note: </span>{refund.notes}</p>}

          <div className="grid grid-cols-3 gap-6 pt-10 text-center text-xs text-muted-foreground">
            {['Prepared by', 'Approved by', 'Received by (customer)'].map((s) => (
              <div key={s} className="border-t border-foreground/60 pt-1.5">{s}</div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
