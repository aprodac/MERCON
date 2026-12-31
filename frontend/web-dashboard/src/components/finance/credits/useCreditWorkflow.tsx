import { useState } from 'react';
import type { Invoice } from '@mercon/shared-types';
import type { CreditNote, CreditNoteApplication, CustomerRefund } from '@/services/financeService';
import { ApplyCreditSheet } from './ApplyCreditSheet';
import { CreditActionDialog, type CreditAction } from './CreditActionDialog';
import { CreditNotePrint } from './CreditNotePrint';
import { RefundSheet } from './RefundSheet';
import { RefundVoucher } from './RefundVoucher';

/**
 * Everything you can do with a credit note or refund, in one place, so the list, the record page
 * and the invoice panel open the same sheets and confirmations. Render `sheets` once.
 */
export function useCreditWorkflow() {
  const [refundFor, setRefundFor] = useState<CreditNote | null>(null);
  const [applyFor, setApplyFor] = useState<{ note: CreditNote } | { invoice: Invoice } | null>(null);
  const [action, setAction] = useState<CreditAction>(null);
  const [printing, setPrinting] = useState<CreditNote | null>(null);
  const [voucher, setVoucher] = useState<CustomerRefund | null>(null);

  return {
    refund: (note: CreditNote) => setRefundFor(note),
    useOnInvoices: (note: CreditNote) => setApplyFor({ note }),
    useOnInvoice: (invoice: Invoice) => setApplyFor({ invoice }),
    voidNote: (note: CreditNote) => setAction({ kind: 'void-note', note }),
    voidRefund: (refund: CustomerRefund) => setAction({ kind: 'void-refund', refund }),
    removeUse: (note: CreditNote, use: CreditNoteApplication) => setAction({ kind: 'remove-use', note, use }),
    printNote: (note: CreditNote) => setPrinting(note),
    printVoucher: (refund: CustomerRefund) => setVoucher(refund),
    sheets: (
      <>
        <RefundSheet note={refundFor} onOpenChange={(o) => !o && setRefundFor(null)} />
        <ApplyCreditSheet target={applyFor} onOpenChange={(o) => !o && setApplyFor(null)} />
        <CreditActionDialog action={action} onClose={() => setAction(null)} onSwitch={setAction} />
        <CreditNotePrint note={printing} onClose={() => setPrinting(null)} />
        <RefundVoucher refund={voucher} onClose={() => setVoucher(null)} />
      </>
    ),
  };
}

export type CreditWorkflow = ReturnType<typeof useCreditWorkflow>;
