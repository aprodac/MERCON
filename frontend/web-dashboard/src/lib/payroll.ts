import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { extractApiErrorMessage } from '@/lib/api';
import { payrollService, type PayPackageFields, type PayrollStatus } from '@/services/payrollService';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** '2026-12' → 'December 2026'. */
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
export const STATUS_TONE: Record<PayrollStatus, 'warning' | 'info' | 'positive'> = { Draft: 'warning', Approved: 'info', Paid: 'positive' };
export const fail = (e: unknown) => toast.error(extractApiErrorMessage(e));

/** Payroll reaches the ledger, the bank balances, advances and truck costs: refresh what shows them. */
export function usePayrollInvalidation() {
  const qc = useQueryClient();
  return () => {
    ['payroll', 'bank-accounts', 'bankAccounts', 'finance-reports', 'journalEntries', 'journal-entries', 'advances', 'driver-pay', 'accounts', 'expenses', 'cost-setup', 'fleet-financials', 'vehicle-financials']
      .forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  };
}

/** Opens payslips in a new tab. The tab opens first: browsers block one opened after a wait. */
export async function openPayslips(runId: string, itemIds?: string[]) {
  const tab = window.open('', '_blank');
  try {
    const url = URL.createObjectURL(await payrollService.payslipPdf(runId, itemIds));
    if (tab) tab.location.href = url;
    else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
  } catch {
    tab?.close();
    toast.error('The payslips could not be made. Try again.');
  }
}

export type PackageDraft = Record<keyof PayPackageFields, string>;
const KEYS: (keyof PayPackageFields)[] = ['base_salary', 'housing_allowance', 'transport_allowance', 'food_allowance', 'other_allowance', 'fixed_deduction'];
export const packageDraft = (p?: PayPackageFields | null): PackageDraft => Object.fromEntries(KEYS.map((k) => [k, p && p[k] ? String(p[k]) : ''])) as PackageDraft;
export const packageValues = (d: PackageDraft): PayPackageFields => Object.fromEntries(KEYS.map((k) => [k, Number(d[k]) || 0])) as unknown as PayPackageFields;
export const packageTotal = (p: PayPackageFields) => p.base_salary + p.housing_allowance + p.transport_allowance + p.food_allowance + p.other_allowance;
