import React from 'react';
import { amountInWords, formatDate, formatMoney } from '@/lib/finance/format';
import type { Advance, Settings } from '@mercon/shared-types';
import { appCurrency } from '@/lib/currency';

interface AdvancePrintVoucherProps {
  advance: Advance;
  settings?: Settings | null;
  onClose?: () => void;
}

export const AdvancePrintVoucher: React.FC<AdvancePrintVoucherProps> = ({
  advance,
  settings,
  onClose,
}) => {
  const isReceipt = advance.direction === 'Received';
  const voucherTitle = isReceipt ? 'RECEIPT VOUCHER' : 'PAYMENT VOUCHER';
  const partyLabel = advance.party_type === 'Customer' ? 'Received From' : 'Paid To';
  const partyName = advance.party?.name || (advance.party_id ? `ID: ${advance.party_id}` : 'General / Not Specified');
  const bankName = advance.account ? `${advance.account.name} (${advance.account.account_code})` : '—';
  const amountWords = amountInWords(advance.amount, advance.currency || appCurrency());

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 bg-charcoal-strong/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      {/* Container with print styles */}
      <div className="bg-card w-full max-w-3xl rounded-xl shadow-2xl border border-border dark:border-border p-8 space-y-6 print:p-0 print:border-none print:shadow-none print:w-full print:max-w-none print:bg-card print:text-black">
        {/* Screen Top Bar */}
        <div className="flex items-center justify-between border-b border-border dark:border-border pb-4 print:hidden">
          <h2 className="text-lg font-bold text-foreground">Print Preview</h2>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-semibold text-muted-foreground dark:text-muted-foreground hover:text-foreground dark:hover:text-slate-100"
            >
              Close
            </button>
            <button
              onClick={handlePrint}
              className="px-4 py-1.5 text-xs font-semibold bg-[#FA634E] hover:bg-[#E54D38] text-white rounded-lg shadow-xs"
            >
              Print Voucher
            </button>
          </div>
        </div>

        {/* Printable Voucher Paper */}
        <div className="space-y-6 text-foreground print:text-black">
          {/* Header */}
          <div className="flex items-start justify-between border-b-2 border-border dark:border-border pb-4 print:border-black">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-foreground print:text-black">
                {settings?.companyLegalName || 'MERCON LOGISTICS'}
              </h1>
              {settings?.vatNumber && (
                <p className="text-xs text-muted-foreground print:text-foreground">VAT Reg No: {settings.vatNumber}</p>
              )}
            </div>
            <div className="text-right">
              <span className="text-lg font-black tracking-wider text-[#FA634E] print:text-black block">
                {voucherTitle}
              </span>
              <span className="font-mono text-xs font-semibold text-foreground print:text-black">
                No: {advance.ref_id || advance.id.slice(0, 10)}
              </span>
            </div>
          </div>

          {/* Details Table Grid */}
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div className="p-3 rounded-lg bg-muted border border-border dark:border-border print:border-border print:bg-card space-y-1">
              <span className="text-muted-foreground print:text-muted-foreground block font-semibold text-[11px] uppercase">Date</span>
              <span className="font-bold text-foreground print:text-black">{formatDate(advance.advance_date)}</span>
            </div>
            <div className="p-3 rounded-lg bg-muted border border-border dark:border-border print:border-border print:bg-card space-y-1">
              <span className="text-muted-foreground print:text-muted-foreground block font-semibold text-[11px] uppercase">{partyLabel}</span>
              <span className="font-bold text-foreground print:text-black">{partyName}</span>
            </div>
          </div>

          {/* Amount Box */}
          <div className="p-4 rounded-xl border-2 border-border dark:border-border print:border-black space-y-2 bg-muted/50 print:bg-card">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground print:text-foreground">Amount</span>
              <span className="font-mono text-2xl font-black text-foreground print:text-black">
                {formatMoney(advance.amount, { currency: advance.currency || appCurrency() })}
              </span>
            </div>
            <div className="pt-2 border-t border-border dark:border-border print:border-border text-xs font-semibold italic text-foreground print:text-black">
              Amount in words: {amountWords}
            </div>
          </div>

          {/* Account & Memo */}
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-border dark:border-border pb-2 print:border-border">
              <span className="text-muted-foreground print:text-muted-foreground font-semibold">{isReceipt ? 'Deposited To' : 'Paid From'}</span>
              <span className="font-medium text-foreground print:text-black">{bankName}</span>
            </div>
            {advance.memo && (
              <div className="flex items-start justify-between border-b border-border dark:border-border pb-2 print:border-border">
                <span className="text-muted-foreground print:text-muted-foreground font-semibold">Memo / Purpose</span>
                <span className="font-medium text-foreground print:text-black max-w-md text-right">{advance.memo}</span>
              </div>
            )}
          </div>

          {/* Signature Lines */}
          <div className="pt-16 grid grid-cols-3 gap-8 text-center text-xs font-semibold text-muted-foreground dark:text-muted-foreground print:text-black">
            <div className="border-t border-border dark:border-border print:border-black pt-2">
              Prepared By
            </div>
            <div className="border-t border-border dark:border-border print:border-black pt-2">
              Approved By
            </div>
            <div className="border-t border-border dark:border-border print:border-black pt-2">
              Receiver Signature
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
