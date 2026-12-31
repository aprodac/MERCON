import { PdfPreviewModal } from '@/components/ui/PdfPreviewModal';
import { getPdf } from '@/lib/companyPdf';
import type { CreditNote } from '@/services/financeService';

/** The tax credit note, on the same form as the tax invoice, with its QR code and stamp. */
export function CreditNotePrint({ note, onClose }: { note: CreditNote | null; onClose: () => void }) {
  if (!note) return null;
  return (
    <PdfPreviewModal
      open
      onClose={onClose}
      title={`Tax credit note ${note.ref_id ?? ''}`.trim()}
      filename={`tax-credit-note-${note.ref_id ?? 'note'}`}
      pdfKey={['credit-note', note.id, note.status]}
      load={() => getPdf(`/invoices/credit-notes/${note.id}/pdf`)}
    />
  );
}
