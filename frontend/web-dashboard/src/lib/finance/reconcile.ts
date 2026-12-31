import type { BankReconciliation, BankTransactionRow } from '@mercon/shared-types';

/** The rules of a bank reconciliation: opening + ticked lines must equal the statement's closing balance. */

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const net = (l: Pick<BankTransactionRow, 'money_in' | 'money_out'>) => r2(l.money_in - l.money_out);
const day = (d: string) => d.slice(0, 10);

/** The latest reconciliation of an account by statement date, or null. */
export function lastReconciliation<T extends Pick<BankReconciliation, 'statement_date'>>(past: T[]): T | null {
  return past.reduce<T | null>((best, r) => (!best || day(r.statement_date) > day(best.statement_date) ? r : best), null);
}

/** Lines a statement can hold: those dated up to its date. `later` is how many come after it. */
export function linesUpTo<T extends Pick<BankTransactionRow, 'date'>>(lines: T[], statementDate: string): { due: T[]; later: number } {
  const due = statementDate ? lines.filter((l) => day(l.date) <= statementDate) : lines;
  return { due, later: lines.length - due.length };
}

export interface ReconcileFigures {
  opening: number;
  count: number;
  moneyIn: number;
  moneyOut: number;
  cleared: number;
  /** Statement minus cleared; null until the statement balance is typed. */
  difference: number | null;
  matched: boolean;
}

export function reconcileFigures(opening: number, ticked: Pick<BankTransactionRow, 'money_in' | 'money_out'>[], statement: number | null): ReconcileFigures {
  const moneyIn = r2(ticked.reduce((s, l) => s + l.money_in, 0));
  const moneyOut = r2(ticked.reduce((s, l) => s + l.money_out, 0));
  const cleared = r2(opening + moneyIn - moneyOut);
  const difference = statement === null ? null : r2(statement - cleared);
  return { opening, count: ticked.length, moneyIn, moneyOut, cleared, difference, matched: difference === 0 };
}

/** Lines that alone explain the difference: ticking (or unticking) one brings it to zero. */
export function explains(lines: Pick<BankTransactionRow, 'line_id' | 'money_in' | 'money_out'>[], ticked: ReadonlySet<string>, difference: number | null): Set<string> {
  if (!difference) return new Set();
  return new Set(lines.filter((l) => (ticked.has(l.line_id) ? r2(-net(l)) : net(l)) === difference).map((l) => l.line_id));
}
