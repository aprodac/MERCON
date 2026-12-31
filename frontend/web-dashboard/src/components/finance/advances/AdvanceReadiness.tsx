import React from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { FixLink, JournalLinesTable, OpenPeriodLink } from '@/components/finance/kit';
import type { Account, AccountingPeriod, AdvanceDirection, AdvancePartyType, BankAccount, Settings } from '@mercon/shared-types';
import { authStore } from '@/store/authStore';
import { formatDate } from '@/lib/finance/format';

/** The ledger account this kind of advance posts to, as chosen in Settings. */
export function defaultAdvanceAccountId(settings: Settings | null | undefined, partyType: AdvancePartyType) {
  if (partyType === 'Customer') return settings?.defaultCustomerAdvanceAccountId;
  if (partyType === 'Provider') return settings?.defaultProviderAdvanceAccountId;
  return settings?.defaultEmployeeAdvanceAccountId;
}

export interface AdvanceBlocker {
  id: string;
  message: string;
  /** Where to put it right. */
  fix?: React.ReactNode;
}

/** Set-up problems the form itself can't solve. Only call once everything has loaded. */
export function advanceBlockers({ partyLabel, advanceDate, advanceAccountId, bankAccounts, periods }: {
  partyLabel: string;
  advanceDate: string;
  advanceAccountId?: string | null;
  bankAccounts: BankAccount[];
  periods: AccountingPeriod[];
}): AdvanceBlocker[] {
  const blockers: AdvanceBlocker[] = [];

  if (advanceDate) {
    const date = new Date(advanceDate);
    const open = periods.some(
      (p) => p.status === 'Open' && new Date(p.start_date) <= date && new Date(p.end_date) >= date,
    );
    if (!open) {
      blockers.push({ id: 'period', message: `No open accounting period covers ${formatDate(advanceDate)}`, fix: <OpenPeriodLink /> });
    }
  }

  if (!advanceAccountId) {
    blockers.push({
      id: 'settings',
      message: `No account is set for ${partyLabel} advances`,
      fix: authStore.getUser()?.role === 'Admin'
        ? <FixLink to="/settings#advance-accounts" label="Choose the account" refresh="settings" />
        : <span className="text-muted-foreground"> Ask an Admin to choose it in Settings.</span>,
    });
  }

  if (bankAccounts.length === 0) {
    blockers.push({
      id: 'bank',
      message: 'There is no bank or cash account yet',
      fix: <FixLink to="/finance/bank-accounts/new" label="Add an account" refresh="bankAccounts" />,
    });
  }

  return blockers;
}

/** One line when all is well; the problems, each with its fix, when not. */
export function AdvanceFormStatus({ blockers, missing, apiError }: {
  blockers: AdvanceBlocker[];
  /** What is still to be filled in, e.g. ['the amount']. */
  missing: string[];
  apiError?: string | null;
}) {
  if (apiError || blockers.length > 0) {
    return (
      <ul role="alert" className="space-y-1 text-xs font-medium text-rose-600 dark:text-rose-400">
        {apiError && (
          <li className="flex items-start gap-1.5">
            <AlertCircle className="mt-px size-3.5 shrink-0" />
            <span>{apiError}</span>
          </li>
        )}
        {blockers.map((b) => (
          <li key={b.id} className="flex items-start gap-1.5">
            <AlertCircle className="mt-px size-3.5 shrink-0" />
            <span>{b.message}{b.fix}</span>
          </li>
        ))}
      </ul>
    );
  }

  if (missing.length > 0) {
    return <p className="text-xs text-muted-foreground">Still needed: {missing.join(', ')}</p>;
  }

  return (
    <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
      <CheckCircle2 className="size-3.5" /> Ready to save
    </p>
  );
}

/** The journal entry that saving will post. */
export function AdvancePostPreview({ direction, amount, bankAccount, advanceAccount }: {
  direction: AdvanceDirection;
  amount: number;
  bankAccount?: Account;
  advanceAccount?: Account;
}) {
  if (amount <= 0 || !bankAccount || !advanceAccount) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card p-4 text-xs text-muted-foreground">
        <p className="font-semibold text-foreground">What will be posted</p>
        <p className="mt-1">Enter the amount to see the ledger entry.</p>
      </div>
    );
  }

  // Money in: Dr bank / Cr advance. Money out: Dr advance / Cr bank.
  const [debit, credit] = direction === 'Received' ? [bankAccount, advanceAccount] : [advanceAccount, bankAccount];
  return (
    <JournalLinesTable
      variant="preview"
      title="What will be posted"
      className="bg-card"
      lines={[
        { account: debit, debit: amount, credit: 0 },
        { account: credit, debit: 0, credit: amount },
      ]}
    />
  );
}
