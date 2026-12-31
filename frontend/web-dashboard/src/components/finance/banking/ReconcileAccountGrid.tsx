import { ArrowRight, CheckCircle2, Wallet } from 'lucide-react';
import type { BankAccount } from '@mercon/shared-types';

import { Chip } from '@/components/ui/chip';
import { getBankInitials, getBankTint, maskAccountNumber } from '@/components/finance/banking/TransferSheet';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cur } from '@/lib/currency';
import { cn } from '@/lib/utils';

export const accountName = (a?: BankAccount | null) => (a?.is_cash ? a.account?.name || 'Cash drawer' : a?.bank_name || a?.account?.name || 'Bank account');

export function BankTile({ account, className }: { account: BankAccount; className?: string }) {
  const tint = getBankTint(account.bank_name, account.is_cash);
  return (
    <span aria-hidden="true" className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg border text-xs font-bold', tint.bg, tint.text, tint.border, className)}>
      {account.is_cash ? <Wallet className="size-4" /> : getBankInitials(account.bank_name)}
    </span>
  );
}

/** Choose what to reconcile: the accounts with the most waiting lines first. */
export function ReconcileAccountGrid({ accounts, onPick }: { accounts: BankAccount[]; onPick: (id: string) => void }) {
  const sorted = [...accounts].sort((a, b) => (b.unreconciled_count ?? 0) - (a.unreconciled_count ?? 0));
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {sorted.map((a) => {
        const waiting = a.unreconciled_count ?? 0;
        return (
          <button
            key={a.id}
            type="button"
            onClick={() => onPick(a.id)}
            className="group flex flex-col gap-3 rounded-xl border bg-card p-3.5 text-left shadow-xs outline-none transition hover:border-ring/50 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex w-full items-center gap-3">
              <BankTile account={a} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-foreground">{accountName(a)}</span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {a.is_cash ? 'Cash' : maskAccountNumber(a.account_number)}{a.account ? ` · ${a.account.account_code}` : ''}
                </span>
              </span>
              {waiting > 0 ? <Chip tone="warning" size="sm" dot>{waiting} to match</Chip> : <Chip tone="positive" size="sm" icon={CheckCircle2}>Up to date</Chip>}
            </span>
            <span className="flex w-full items-end justify-between gap-3">
              <span>
                <span className="block text-[11px] text-muted-foreground">Balance in the books</span>
                <span className="block text-lg font-semibold leading-6 text-foreground">
                  <span className="mr-1 text-[11px] font-medium text-muted-foreground">{cur(a.currency)}</span>
                  <span className="fin-num">{formatMoney(a.book_balance ?? a.opening_balance)}</span>
                </span>
              </span>
              <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                {a.last_reconciled_at ? `Reconciled to ${formatDate(a.last_reconciled_at)}` : 'Never reconciled'}
                <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
