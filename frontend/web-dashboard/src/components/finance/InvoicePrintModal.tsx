import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileCheck2, FileText, Loader2, Printer, X } from 'lucide-react';
import type { Invoice } from '@mercon/shared-types';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { financeService } from '@/services/financeService';

interface InvoicePrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: Invoice | null;
  /** Approve from the preview of a draft. */
  onApprove?: (invoice: Invoice) => void;
}

/**
 * The tax invoice as the server makes it: the same PDF the operator app shares, with the real
 * ZATCA QR code, letterhead, stamp and bank accounts. Never draw a second version here.
 * Download and Print are the same file. A draft is only a preview: no QR code, nothing to download.
 */
export function InvoicePrintModal({ isOpen, onClose, invoice, onApprove }: InvoicePrintModalProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [url, setUrl] = useState<string | null>(null);

  const { data: pdf, isError, refetch, isFetching } = useQuery({
    queryKey: ['invoices', 'pdf', invoice?.id, invoice?.status],
    queryFn: () => financeService.getInvoicePdf(invoice!.id),
    enabled: isOpen && !!invoice,
    staleTime: 0,
    gcTime: 0,
  });

  useEffect(() => {
    if (!pdf) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(pdf);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [pdf]);

  if (!invoice) return null;
  const ref = invoice.ref_id || 'draft';
  const draft = invoice.status === 'Draft';

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent hideCloseButton aria-describedby={undefined} className="max-w-4xl h-[92vh] p-0 sm:p-0 gap-0 border border-border shadow-2xl overflow-hidden flex flex-col rounded-xl">
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-border shrink-0">
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <FileText className="size-4 text-brand" /> {draft ? 'Draft invoice' : 'Tax invoice'} {invoice.ref_id ?? ''}
          </DialogTitle>
          <div className="flex items-center gap-2">
            {draft && (
              <>
                <span className="text-xs text-muted-foreground">Approve it to get the QR invoice.</span>
                {onApprove && <Button size="sm" className="gap-1.5 bg-brand text-white hover:bg-brand-hover" onClick={() => onApprove(invoice)}><FileCheck2 className="size-4" /> Approve</Button>}
              </>
            )}
            {url && !draft && (
              <>
                <Button asChild variant="outline" size="sm">
                  <a href={url} download={`tax-invoice-${ref.replace(/[^A-Za-z0-9-]+/g, '-')}.pdf`}><Download className="size-4" /> Download</a>
                </Button>
                <Button size="sm" onClick={() => frameRef.current?.contentWindow?.print()}><Printer className="size-4" /> Print</Button>
              </>
            )}
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close"><X className="size-4" /></Button>
          </div>
        </div>
        <div className="flex-1 min-h-0 bg-muted">
          {url ? (
            <iframe ref={frameRef} src={draft ? `${url}#toolbar=0` : url} title={`${draft ? 'Draft' : 'Tax'} invoice ${ref}`} className="h-full w-full border-0" />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
              {isError && !isFetching ? (
                <>
                  <p>The invoice PDF could not be made.</p>
                  <Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>
                </>
              ) : (
                <><Loader2 className="size-5 animate-spin" /><p>Preparing the invoice…</p></>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
