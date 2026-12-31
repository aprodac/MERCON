import type { Advance } from '@mercon/shared-types';
import { PdfPreviewModal } from '@/components/ui/PdfPreviewModal';
import { getPdf } from '@/lib/companyPdf';

/** Receipt voucher (money received) or payment voucher (money paid out), on the company's letterhead. */
export function AdvancePrintVoucher({ advance, onClose }: { advance: Advance; onClose: () => void }) {
  const kind = advance.direction === 'Received' ? 'Receipt' : 'Payment';
  return (
    <PdfPreviewModal
      open
      onClose={onClose}
      title={`${kind} voucher ${advance.ref_id ?? ''}`.trim()}
      filename={`${kind.toLowerCase()}-voucher-${advance.ref_id ?? 'advance'}`}
      pdfKey={['advance', advance.id, advance.status]}
      load={() => getPdf(`/advances/${advance.id}/pdf`)}
    />
  );
}
