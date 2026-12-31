import { describe, expect, it } from 'vitest';
import { ALL_MONTHS, billMonths, defaultMonth, groupTrips, isPeriodNote, periodDays, periodMonths, periodNote, periodOf, pickGroups, pickTrips } from './billPeriod';

const trip = (id: string, start: string, type: string | null, amount = 100, charges: number[] = []) => ({ id, actual_start: start, operation_type: type, billing_amount: amount, charges: charges.map((a, i) => ({ id: `${id}${i}`, amount: a, rate: a, quantity: 1 })) });
const groups = groupTrips([
  trip('a', '2026-11-30T20:59:00Z', 'Monthly'),
  // 1 December in Riyadh
  trip('b', '2026-11-30T21:30:00Z', 'MONTHLY', 200),
  trip('c', '2026-12-05T08:00:00Z', 'EXTRA', 300, [50]),
  trip('d', '2026-12-06T08:00:00Z', 'Extra', 0),
]);

describe('billing a month', () => {
  it('splits by the month a trip loaded in Riyadh, and by monthly or extra', () => {
    expect(billMonths(groups)).toEqual(['2026-12', '2026-11']);
    expect(pickGroups(groups, '2026-12', 'Monthly')).toEqual({ trip_ids: ['b'], amount: 200, missing: 0 });
    expect(pickGroups(groups, '2026-12', 'Extra')).toEqual({ trip_ids: ['c'], amount: 350, missing: 1 });
    expect(pickGroups(groups, '2026-12', 'all').trip_ids).toEqual(['b', 'c']);
    expect(pickGroups(groups, ALL_MONTHS, 'all').trip_ids).toEqual(['a', 'b', 'c']);
  });
  it('bills only the ticked trips, charges included', () => {
    const dec = groupTrips([trip('b', '2026-12-01T08:00:00Z', 'Monthly', 200), trip('c', '2026-12-05T08:00:00Z', 'Monthly', 300, [50]), trip('e', '2026-12-06T08:00:00Z', 'Extra', 400)]);
    const none = new Map<string, number>();
    // Whole groups need no trip amounts
    expect(pickTrips(dec, '2026-12', 'all', new Set(['b', 'c']), none)).toEqual({ trip_ids: ['b', 'c'], amount: 550 });
    // Part of a group: unknown until its trips are loaded
    expect(pickTrips(dec, '2026-12', 'all', new Set(['c', 'e']), none)).toEqual({ trip_ids: ['c', 'e'], amount: null });
    expect(pickTrips(dec, '2026-12', 'all', new Set(['c', 'e']), new Map([['c', 350]]))).toEqual({ trip_ids: ['c', 'e'], amount: 750 });
    // A ticked trip outside the chosen month or kind is not billed
    expect(pickTrips(dec, '2026-12', 'Monthly', new Set(['c', 'b', 'e']), none).trip_ids).toEqual(['b', 'c']);
    expect(pickTrips(dec, '2026-11', 'all', new Set(['c']), none)).toEqual({ trip_ids: [], amount: 0 });
  });
  it('starts on last month early in a month, this month late in it, else the newest', () => {
    const months = ['2027-01', '2026-12', '2026-11'];
    expect(defaultMonth(months, '2027-01-03')).toBe('2026-12');
    expect(defaultMonth(months, '2027-01-28')).toBe('2027-01');
    expect(defaultMonth(['2026-10'], '2027-01-28')).toBe('2026-10');
    expect(defaultMonth([], '2027-01-28')).toBe(ALL_MONTHS);
  });
  it('names the period, and knows its own note from a typed one', () => {
    expect(periodNote('2026-12', 'Extra')).toBe('Extra trips of December 2026');
    expect(periodNote(ALL_MONTHS, 'Extra')).toBeNull();
    expect(isPeriodNote(periodNote('2026-12', 'all') as string)).toBe(true);
    expect(isPeriodNote('Trips of December 2026, gate 4')).toBe(false);
  });
});

describe('the days an invoice covers', () => {
  const p = (trips_from: string | null, trips_to: string | null) => ({ trips_from, trips_to });
  it('says the month, or from which month to which', () => {
    expect(periodMonths(p('2026-12-03', '2026-12-28'))).toBe('December 2026');
    expect(periodMonths(p('2026-10-03', '2026-12-28'))).toBe('October – December 2026');
    expect(periodMonths(p('2026-11-03', '2027-01-02'))).toBe('November 2026 – January 2027');
    expect(periodMonths(p(null, null))).toBeNull();
  });
  it('says the first and last day', () => {
    expect(periodDays(p('2026-12-03', '2026-12-28'))).toBe('3 Dec – 28 Dec 2026');
    expect(periodDays(p('2026-12-03', '2026-12-03'))).toBe('3 Dec 2026');
    expect(periodDays(p('2026-12-30', '2027-01-02'))).toBe('30 Dec 2026 – 2 Jan 2027');
  });
  it('reads it from trips, on the day they loaded in Riyadh', () => {
    expect(periodOf([trip('x', '2026-11-30T21:30:00Z', null), trip('y', '2026-12-05T08:00:00Z', null)])).toEqual({ trips_from: '2026-12-01', trips_to: '2026-12-05', trip_count: 2 });
    expect(periodOf([])).toEqual({ trips_from: null, trips_to: null, trip_count: 0 });
  });
});
