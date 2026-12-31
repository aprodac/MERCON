import { describe, expect, it } from 'vitest';
import { explains, lastReconciliation, linesUpTo, reconcileFigures } from './reconcile';

const line = (line_id: string, date: string, money_in: number, money_out = 0) => ({ line_id, date, money_in, money_out });
const lines = [line('a', '2026-12-01', 1000.1), line('b', '2026-12-10', 0, 200.2), line('c', '2026-12-31', 50), line('d', '2027-01-02', 70)];

describe('bank reconciliation', () => {
  it('carries on from the latest statement, whatever the order', () => {
    const past = [{ statement_date: '2026-10-31T00:00:00Z' }, { statement_date: '2026-11-30T00:00:00Z' }, { statement_date: '2026-09-30T00:00:00Z' }];
    expect(lastReconciliation(past)).toBe(past[1]);
    expect(lastReconciliation([])).toBeNull();
  });
  it('leaves out lines after the statement date', () => {
    const { due, later } = linesUpTo(lines, '2026-12-31');
    expect(due.map((l) => l.line_id)).toEqual(['a', 'b', 'c']);
    expect(later).toBe(1);
  });
  it('matches to the halala, and only once a statement balance is typed', () => {
    expect(reconcileFigures(0.2, lines.slice(0, 2), 800.1)).toMatchObject({ moneyIn: 1000.1, moneyOut: 200.2, cleared: 800.1, difference: 0, matched: true });
    expect(reconcileFigures(0, lines.slice(0, 2), null)).toMatchObject({ difference: null, matched: false });
    expect(reconcileFigures(0, [], 0.01).matched).toBe(false);
  });
  it('points at a line that alone explains the difference', () => {
    expect([...explains(lines, new Set(['a']), -200.2)]).toEqual(['b']);
    // Ticked by mistake
    expect([...explains(lines, new Set(['a', 'c']), -50)]).toEqual(['c']);
    expect(explains(lines, new Set(), 0).size).toBe(0);
    expect(explains(lines, new Set(), null).size).toBe(0);
  });
});
