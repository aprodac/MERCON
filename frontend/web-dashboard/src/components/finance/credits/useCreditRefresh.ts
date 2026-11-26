import { useQueryClient } from '@tanstack/react-query';

/** Everything a credit note, its uses or its refunds change. */
export function useCreditRefresh() {
  const queryClient = useQueryClient();
  return () =>
    ['invoices', 'credit-notes', 'refunds', 'finance-reports', 'journalEntries', 'bank-accounts'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
}

export function apiError(err: any, fallback: string): string {
  const e = err?.response?.data?.error;
  return (typeof e === 'string' ? e : e?.message) || fallback;
}
