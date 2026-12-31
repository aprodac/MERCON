import { FileCheck2 } from 'lucide-react';
import type { Invoice } from '@mercon/shared-types';
import { Button } from '@/components/ui/button';
import { PdfPreviewModal } from '@/components/ui/PdfPreviewModal';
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
  if (!invoice) return null;
  const draft = invoice.status === 'Draft';
  return (
    <PdfPreviewModal
      open={isOpen}
      onClose={onClose}
      title={`${draft ? 'Draft invoice' : 'Tax invoice'} ${invoice.ref_id ?? ''}`.trim()}
      filename={`tax-invoice-${invoice.ref_id || 'draft'}`}
      pdfKey={['invoice', invoice.id, invoice.status]}
      load={() => financeService.getInvoicePdf(invoice.id)}
      previewOnly={draft}
      actions={draft && (
        <>
          <span className="text-xs text-muted-foreground">Approve it to get the QR invoice.</span>
          {onApprove && <Button size="sm" className="gap-1.5 bg-brand text-white hover:bg-brand-hover" onClick={() => onApprove(invoice)}><FileCheck2 className="size-4" /> Approve</Button>}
        </>
      )}
    />
  );
}
