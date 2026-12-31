import { describe, expect, it } from 'vitest';
import { SAUDI_TRANSFER_PRICES, transferWaysFor, type TransferWay } from '@mercon/shared-types';
import { feeFromTotal, feeProblem, suggestFee, usualFee } from './bankFee';

const f = (way: TransferWay, amount: number) => usualFee(way, amount, 'b', {}, 'SAR');

describe('bank fee', () => {
  it('follows how it was sent and the amount', () => {
    expect([f('instant', 2500), f('instant', 2500.01), f('instant', 20000)]).toEqual([0.58, 1.15, 1.15]);
    expect([f('next_day', 30000), f('same_day', 30000), f('branch_next_day', 500), f('branch_same_day', 500)]).toEqual([5.75, 8.05, 17.25, 28.75]);
    expect([f('same_bank', 30000), f('other', 500)]).toEqual([0, 0]);
  });
  it('instant stops at 20,000; the amount moving past it changes the way', () => {
    expect(transferWaysFor(20000)).toContain('instant');
    expect(transferWaysFor(20000.01)).not.toContain('instant');
    expect(suggestFee(8000, 'b', 'Bank Transfer', '', {}, 'SAR')).toEqual({ way: 'instant', fee: '1.15' });
    expect(suggestFee(30000, 'b', 'Bank Transfer', 'instant', {}, 'SAR')).toEqual({ way: 'same_day', fee: '8.05' });
    expect(suggestFee(30000, 'b', 'Bank Transfer', 'next_day', {}, 'SAR')).toEqual({ way: 'next_day', fee: '5.75' });
  });
  it('a card or cheque starts with no fee', () => {
    expect(suggestFee(500, 'b', 'Cheque', '', {}, 'SAR')).toEqual({ way: 'other', fee: '' });
  });
  it('uses the bank’s own prices, and none outside Saudi Arabia unless set', () => {
    const own = { b: { ...SAUDI_TRANSFER_PRICES, same_day: 28.75 } };
    expect(usualFee('same_day', 30000, 'b', own, 'SAR')).toBe(28.75);
    expect(usualFee('same_day', 30000, 'other', own, 'SAR')).toBe(8.05);
    expect(usualFee('same_day', 30000, 'b', {}, 'INR')).toBeNull();
    expect(usualFee('same_day', 30000, 'b', own, 'INR')).toBe(28.75);
  });
  it('works the fee out of a typed total, to the halala', () => {
    expect(feeFromTotal(8000, '8001.15')).toBe('1.15');
    expect(feeFromTotal(8000, '')).toBe('');
    expect(feeProblem(feeFromTotal(8000, '7999'))).toMatch(/less than the amount/);
    expect(feeProblem('')).toBeNull();
  });
});
