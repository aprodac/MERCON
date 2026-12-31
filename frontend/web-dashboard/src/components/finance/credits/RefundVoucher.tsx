import { PdfPreviewModal } from '@/components/ui/PdfPreviewModal';
import { getPdf } from '@/lib/companyPdf';
import type { CustomerRefund } from '@/services/financeService';

/** Payment voucher for a customer refund, on the company's letterhead, for the file and the customer's signature. */
export function RefundVoucher({ refund, onClose }: { refund: CustomerRefund | null; onClose: () => void }) {
  if (!refund) return null;
  return (
    <PdfPreviewModal
      open
      onClose={onClose}
      title={`Refund voucher ${refund.ref_id ?? ''}`.trim()}
      filename={`refund-voucher-${refund.ref_id ?? 'refund'}`}
      pdfKey={['refund', refund.id, refund.status]}
      load={() => getPdf(`/invoices/refunds/${refund.id}/pdf`)}
    />
  );
}
