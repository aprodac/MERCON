import { useQueryClient } from '@tanstack/react-query';

/** Everything a credit note, its uses or its refunds change. */
export function useCreditRefresh() {
  const queryClient = useQueryClient();
  return () =>
    ['invoices', 'credit-notes', 'refunds', 'finance-reports', 'journalEntries', 'bank-accounts'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
}

export function apiError(err: any, fallback: string): string {
  const d = err?.response?.data;
  const e = d?.error;
  // Two API shapes: { error: { code, message } } and { error: 'CODE', message }
  return (typeof e === 'object' ? e?.message : d?.message) || (typeof e === 'string' ? e : '') || fallback;
}
