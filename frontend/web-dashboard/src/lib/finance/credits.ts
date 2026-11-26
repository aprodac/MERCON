/**
 * Credit notes (sales returns) and refunds: display state and allocation helpers.
 * Figures follow the API (utils/creditNoteEngine): remaining = total − applied − refunded.
 */
import type { CreditNote } from '@/services/financeService';

const r2 = (n: number) => Math.round(n * 100) / 100;
const EPS = 0.005;

/** Display state of a credit note — keys of FIN_STATUS_REGISTRY in lib/finance/chips. */
export type CreditDisplayStatus = 'Void' | 'CreditLeft' | 'Refunded' | 'UsedRefunded' | 'CreditUsed';

export function creditDisplayStatus(n: Pick<CreditNote, 'status' | 'remaining_amount' | 'applied_amount' | 'refunded_amount'>): CreditDisplayStatus {
  if (n.status === 'Void') return 'Void';
  if (n.remaining_amount > EPS) return 'CreditLeft';
  if (n.refunded_amount > EPS) return n.applied_amount > EPS ? 'UsedRefunded' : 'Refunded';
  return 'CreditUsed';
}

/** How much of the note is settled (used on invoices or refunded), 0–100. */
export function settledPct(n: Pick<CreditNote, 'total_amount' | 'applied_amount' | 'refunded_amount'>): number {
  if (!(n.total_amount > 0)) return 0;
  return Math.min(100, Math.round(((n.applied_amount + n.refunded_amount) / n.total_amount) * 100));
}

/** Steps for the record's status bar: Issued → Settling → Settled (Void collapses to Issued → Void). */
export function creditSteps(n: Pick<CreditNote, 'status' | 'remaining_amount' | 'applied_amount' | 'refunded_amount' | 'credit_date' | 'voided_at'>) {
  if (n.status === 'Void') return { steps: [{ key: 'issued', label: 'Issued', at: n.credit_date }, { key: 'void', label: 'Void', at: n.voided_at }], current: 'void' };
  const touched = n.applied_amount + n.refunded_amount > EPS;
  const current = n.remaining_amount <= EPS ? 'settled' : touched ? 'settling' : 'issued';
  return {
    steps: [
      { key: 'issued', label: 'Issued', at: n.credit_date },
      { key: 'settling', label: 'Partly used' },
      { key: 'settled', label: 'Fully used / refunded' },
    ],
    current,
  };
}

export interface OpenInvoiceLite {
  id: string;
  balance: number;
  /** Due date (or invoice date) — oldest is paid first. */
  date: string;
}

/** Spreads `credit` over open invoices, oldest first, never more than an invoice owes. */
export function allocateOldestFirst(invoices: OpenInvoiceLite[], credit: number): Record<string, number> {
  let left = r2(credit);
  const out: Record<string, number> = {};
  for (const inv of [...invoices].sort((a, b) => a.date.localeCompare(b.date))) {
    if (left <= EPS) break;
    const take = r2(Math.min(left, inv.balance));
    if (take > EPS) {
      out[inv.id] = take;
      left = r2(left - take);
    }
  }
  return out;
}

/** Problems with a manual allocation: none over its invoice, total within the credit. */
export function allocationProblems(rows: { id: string; label: string; balance: number }[], amounts: Record<string, number>, credit: number): string[] {
  const out: string[] = [];
  for (const r of rows) {
    const a = amounts[r.id] ?? 0;
    if (a < 0) out.push(`${r.label}: the amount can't be negative.`);
    else if (a - r.balance > EPS) out.push(`${r.label} only owes ${r.balance.toFixed(2)}.`);
  }
  const total = r2(Object.values(amounts).reduce((t, a) => t + (a > 0 ? a : 0), 0));
  if (total - credit > EPS) out.push(`That is ${(total - credit).toFixed(2)} more than the credit available (${credit.toFixed(2)}).`);
  return out;
}
