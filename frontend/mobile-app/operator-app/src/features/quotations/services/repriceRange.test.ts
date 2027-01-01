/** Run: npx tsx src/features/quotations/services/repriceRange.test.ts */
declare const require: (m: string) => any; // node's test runner (this file runs under tsx)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
import { idsInRange, monthDays } from './repriceRange';

const trips = [{ id: 'c', day: '2027-01-01' }, { id: 'b', day: '2026-12-31' }, { id: 'a', day: '2026-12-01' }];

describe('picking trips by day', () => {
  it('both ends count, and either can be open', () => {
    assert.deepEqual(idsInRange(trips, { from: '2026-12-01', to: '2026-12-31' }), ['b', 'a']);
    assert.deepEqual(idsInRange(trips, { from: '2026-12-31', to: null }), ['c', 'b']);
    assert.deepEqual(idsInRange(trips, { from: null, to: null }), ['c', 'b', 'a']);
  });
  it('months, across a year and in February', () => {
    assert.deepEqual(monthDays('2027-01-15', 0), { from: '2027-01-01', to: '2027-01-31' });
    assert.deepEqual(monthDays('2027-01-31', 1), { from: '2026-12-01', to: '2026-12-31' });
    assert.deepEqual(monthDays('2027-03-31', 1), { from: '2027-02-01', to: '2027-02-28' });
  });
});
