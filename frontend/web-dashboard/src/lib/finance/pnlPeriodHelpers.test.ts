import { expect, test } from 'vitest';
import { resolveCompareColumns } from './pnlPeriodHelpers';

const span = (from: string, to: string, by: 'monthly' | 'quarterly' | 'previous_period') => resolveCompareColumns(from, to, by).map((c) => [c.label, c.from, c.to]);

test('monthly columns stop at the last month of the report', () => {
  expect(span('2026-10-01', '2026-12-31', 'monthly')).toEqual([
    ['Oct 2026', '2026-10-01', '2026-10-31'],
    ['Nov 2026', '2026-11-01', '2026-11-30'],
    ['Dec 2026', '2026-12-01', '2026-12-31'],
  ]);
});
test('a part month keeps its own dates', () => expect(span('2026-12-10', '2026-12-20', 'monthly')).toEqual([['Dec 2026', '2026-12-10', '2026-12-20']]));
test('quarters too', () => expect(span('2026-07-01', '2026-12-31', 'quarterly').map((c) => c[0])).toEqual(['Q3 2026', 'Q4 2026']));
test('the previous period has as many days', () => expect(span('2026-12-01', '2026-12-31', 'previous_period')).toEqual([['Previous Period', '2026-10-31', '2026-11-30']]));
