import { describe, expect, it } from 'vitest';
import { financeTodo, outlookSteps, profitSplit } from '@mercon/shared-types';
import { change } from './overview';

const summary = { trips: 2, revenue: 1000, driver_pay: 200, subcontract: 0, expenses: 300, cost: 500, profit: 500, margin_pct: 50, loss_trips: 0, unpriced_trips: 0, after_all_costs: 400, other_costs: 100 };

describe('finance dashboard', () => {
  it('compares in % between two profits, and in riyals around a loss', () => {
    expect(change(120, 100)).toEqual({ up: true, flat: false, text: '20%' });
    expect(change(-500, 1000)).toEqual({ up: false, flat: false, text: '1.5k' });
    expect(change(100, 100)?.flat).toBe(true);
    expect(change(100, null)).toBeNull();
  });
  it('splits what was billed, and claims no profit while no cost is entered', () => {
    const s = profitSplit(summary);
    expect(s.keptPct).toBe(40);
    expect(s.parts.reduce((a, p) => a + p.value, 0) + summary.after_all_costs).toBe(summary.revenue);
    expect(profitSplit({ ...summary, driver_pay: 0, expenses: 0, other_costs: 0, after_all_costs: 1000 })).toMatchObject({ noCosts: true, keptPct: null });
  });
  it('walks from cash today to the end, also below zero', () => {
    const steps = outlookSteps({ cash: 100, customers: 50, bills: 200, drivers: 50, end: -100, late_customers: 0 });
    expect(steps.map((s) => s.to)).toEqual([100, 150, -50, -100, -100]);
    expect(Math.min(...steps.map((s) => s.left))).toBe(0);
    expect(Math.max(...steps.map((s) => s.left + s.width))).toBeCloseTo(100);
  });
  it('lists the most pressing first and unpriced trips once', () => {
    const list = financeTodo([{ kind: 'reconcile', count: 1, amount: 0 }, { kind: 'missing_price', count: 2, amount: 0 }, { kind: 'collect', count: 3, amount: 9 }], [{ kind: 'unpriced', count: 1 }, { kind: 'loss_trips', count: 1 }]);
    expect(list.map((t) => t.kind)).toEqual(['collect', 'loss_trips', 'missing_price', 'reconcile']);
  });
});
