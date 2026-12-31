import React from 'react';
import { Check, X, AlertCircle } from 'lucide-react';
import { FixLink, JournalLinesTable, OpenPeriodLink } from '@/components/finance/kit';
import type { Account, AdvancePartyType, AdvanceDirection, AccountingPeriod, Settings } from '@mercon/shared-types';
import { authStore } from '@/store/authStore';
import { cur } from '@/lib/currency';

interface ReadinessCheck {
  id: string;
  label: string;
  passed: boolean;
  errorMsg?: string;
  /** Where to put it right, shown when the check fails. */
  fix?: React.ReactNode;
}

interface AdvanceReadinessRailProps {
  partyType: AdvancePartyType;
  direction: AdvanceDirection;
  amount: number;
  advanceDate: string;
  accountId: string;
  bankAccounts: any[];
  accounts: Account[];
  periods: AccountingPeriod[];
  settings?: Settings | null;
  apiError?: string | null;
}

export const AdvanceReadinessRail: React.FC<AdvanceReadinessRailProps> = ({
  partyType,
  direction,
  amount,
  advanceDate,
  accountId,
  bankAccounts,
  accounts,
  periods,
  settings,
  apiError,
}) => {
  // 1. Resolve configured default advance account ID from settings
  let defaultAdvAccountId: string | null | undefined = null;
  let defaultAdvAccountName = 'Default Advance Account';

  if (direction === 'Received' && partyType === 'Customer') {
    defaultAdvAccountId = settings?.defaultCustomerAdvanceAccountId;
    defaultAdvAccountName = 'Customer Advances Liability (2210)';
  } else if (direction === 'Paid') {
    if (partyType === 'Provider') {
      defaultAdvAccountId = settings?.defaultProviderAdvanceAccountId;
      defaultAdvAccountName = 'Provider Advances Asset (1310)';
    } else if (partyType === 'Employee') {
      defaultAdvAccountId = settings?.defaultEmployeeAdvanceAccountId;
      defaultAdvAccountName = 'Employee Advances Asset (1320)';
    }
  }

  const configuredAdvAccount = accounts.find((a) => a.id === defaultAdvAccountId);
  if (configuredAdvAccount) {
    defaultAdvAccountName = `${configuredAdvAccount.name} (${configuredAdvAccount.account_code})`;
  }

  // Selected Bank Account
  const selectedBankObj = accounts.find((a) => a.id === accountId);
  const selectedBankName = selectedBankObj
    ? `${selectedBankObj.name} (${selectedBankObj.account_code})`
    : 'Selected Bank / Cash Account';

  // 2. Readiness Checks
  const dateObj = new Date(advanceDate);
  const openPeriodCoversDate = periods.some(
    (p) =>
      p.status === 'Open' &&
      new Date(p.start_date) <= dateObj &&
      new Date(p.end_date) >= dateObj
  );

  const checks: ReadinessCheck[] = [
    {
      id: 'period',
      label: `Open period covers ${advanceDate}`,
      passed: openPeriodCoversDate,
      errorMsg: 'No open accounting period covers this date',
      fix: <OpenPeriodLink />,
    },
    {
      id: 'settings',
      label: `Default ${partyType} advance account configured in Settings`,
      passed: Boolean(defaultAdvAccountId),
      errorMsg: `No account is set for ${partyType === 'Employee' ? 'driver' : partyType.toLowerCase()} advances`,
      fix: authStore.getUser()?.role === 'Admin'
        ? <FixLink to="/settings#advance-accounts" label="Choose the account" refresh="settings" />
        : <span className="text-muted-foreground"> Ask an Admin to choose it in Settings.</span>,
    },
    {
      id: 'bank',
      label: 'Bank or cash account selected',
      passed: Boolean(accountId),
      errorMsg: 'Select a deposit/payment account',
      fix: bankAccounts.length === 0 ? <FixLink to="/finance/bank-accounts/new" label="Add an account" refresh="bankAccounts" /> : undefined,
    },
    {
      id: 'amount',
      label: `Amount is greater than 0.00 ${cur()}`,
      passed: amount > 0,
      errorMsg: 'Amount must be greater than 0',
    },
  ];

  const allPassed = checks.every((c) => c.passed);

  // 3. Generate Will Post Preview Lines
  const previewLines = React.useMemo(() => {
    if (amount <= 0 || !accountId || !defaultAdvAccountId) return [];

    const bankAcc = selectedBankObj || { account_code: '1010', name: 'Bank Account' };
    const advAcc = configuredAdvAccount || { account_code: 'ADV', name: defaultAdvAccountName };

    if (direction === 'Received') {
      // Dr Bank / Cr Customer Advance Liability
      return [
        { account: bankAcc as Account, debit: amount, credit: 0 },
        { account: advAcc as Account, debit: 0, credit: amount },
      ];
    } else {
      // Dr Provider/Employee Advance Asset / Cr Bank
      return [
        { account: advAcc as Account, debit: amount, credit: 0 },
        { account: bankAcc as Account, debit: 0, credit: amount },
      ];
    }
  }, [amount, accountId, defaultAdvAccountId, selectedBankObj, configuredAdvAccount, direction, defaultAdvAccountName]);

  return (
    <div className="w-full lg:w-[360px] shrink-0 space-y-4">
      {/* Readiness Checks Card */}
      <div className="p-4 rounded-xl border border-border dark:border-border bg-card space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground dark:text-muted-foreground">
          Readiness Checks
        </h3>

        <div className="space-y-2">
          {checks.map((check) => (
            <div key={check.id} className="flex items-start gap-2.5 text-xs">
              <div
                className={`mt-0.5 w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                  check.passed
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-600/20 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                    : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 ring-1 ring-inset ring-rose-600/20 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                }`}
              >
                {check.passed ? <Check className="w-2.5 h-2.5 stroke-[3]" /> : <X className="w-2.5 h-2.5 stroke-[3]" />}
              </div>
              <div className="flex-1">
                <span
                  className={
                    check.passed
                      ? 'text-foreground  font-medium'
                      : 'text-rose-600 dark:text-rose-400 font-semibold'
                  }
                >
                  {check.passed ? check.label : check.errorMsg}
                </span>
                {!check.passed && check.fix}
              </div>
            </div>
          ))}
        </div>

        {/* API Error Box */}
        {apiError && (
          <div className="p-3 rounded-xl bg-rose-500/10 text-rose-700 dark:text-rose-300 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 flex items-start gap-2 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <div className="font-medium">{apiError}</div>
          </div>
        )}
      </div>

      {/* Will Post Preview Card */}
      <div className="p-4 rounded-xl border border-border dark:border-border bg-card space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground dark:text-muted-foreground">
          Will Post (GL Preview)
        </h3>

        {previewLines.length > 0 ? (
          <JournalLinesTable lines={previewLines as any} variant="preview" />
        ) : (
          <div className="p-4 text-center text-xs text-muted-foreground dark:text-muted-foreground border border-dashed border-border dark:border-border rounded-xl">
            Complete form fields to preview entry.
          </div>
        )}
      </div>
    </div>
  );
};
