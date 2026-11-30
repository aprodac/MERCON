import { describe, expect, it } from 'vitest';
import { allocateOldestFirst, allocationProblems, creditDisplayStatus, creditSteps, settledPct } from './credits';

const note = (o: Partial<{ status: 'Issued' | 'Void'; total_amount: number; applied_amount: number; refunded_amount: number; remaining_amount: number }>) => ({
  status: 'Issued' as const, total_amount: 1150, applied_amount: 0, refunded_amount: 0, remaining_amount: 1150, credit_date: '2026-11-26', voided_at: null, ...o,
});

describe('credit notes', () => {
  it('names where the credit stands', () => {
    expect(creditDisplayStatus(note({}))).toBe('CreditLeft');
    expect(creditDisplayStatus(note({ applied_amount: 1150, remaining_amount: 0 }))).toBe('CreditUsed');
    expect(creditDisplayStatus(note({ refunded_amount: 1150, remaining_amount: 0 }))).toBe('Refunded');
    expect(creditDisplayStatus(note({ applied_amount: 500, refunded_amount: 650, remaining_amount: 0 }))).toBe('UsedRefunded');
    expect(creditDisplayStatus(note({ status: 'Void' }))).toBe('Void');
  });

  it('shows how much is settled and the step', () => {
    expect(settledPct(note({ applied_amount: 575, remaining_amount: 575 }))).toBe(50);
    expect(creditSteps(note({})).current).toBe('issued');
    expect(creditSteps(note({ applied_amount: 100, remaining_amount: 1050 })).current).toBe('settling');
    expect(creditSteps(note({ refunded_amount: 1150, remaining_amount: 0 })).current).toBe('settled');
    expect(creditSteps(note({ status: 'Void' })).steps.map((s) => s.key)).toEqual(['issued', 'void']);
  });

  it('allocates oldest first, never more than owed', () => {
    const inv = [
      { id: 'b', balance: 300, date: '2026-11-10' },
      { id: 'a', balance: 200, date: '2026-10-01' },
      { id: 'c', balance: 900, date: '2026-11-20' },
    ];
    expect(allocateOldestFirst(inv, 650)).toEqual({ a: 200, b: 300, c: 150 });
    expect(allocateOldestFirst(inv, 100)).toEqual({ a: 100 });
  });

  it('flags allocations over an invoice or over the credit', () => {
    const rows = [{ id: 'a', label: 'INV-1', balance: 200 }, { id: 'b', label: 'INV-2', balance: 300 }];
    expect(allocationProblems(rows, { a: 200, b: 100 }, 300)).toEqual([]);
    expect(allocationProblems(rows, { a: 250 }, 300)[0]).toMatch(/only owes 200.00/);
    expect(allocationProblems(rows, { a: 200, b: 300 }, 300)[0]).toMatch(/200.00 more than the credit/);
  });
});
