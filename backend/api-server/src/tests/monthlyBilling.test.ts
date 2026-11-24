import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extraTripsOn, monthlySetSummaries, type MonthlyBoardCompany, type MonthlyBoardTrip } from '@mercon/shared-types';

// Lazin, 9 Nov (#8952–#8955): Monthly by its daily set (06:00 cut-off), Extra by calendar day.
const TZ = 'Asia/Riyadh';
const trip = (id: string, start: string, billing: string, status = 'Scheduled'): MonthlyBoardTrip => ({
  id, ref_id: id, status, date: start.slice(0, 10), planned_start: start, planned_end: null, actual_start: null, actual_end: null,
  date_is_inferred: false, driver: null, vehicle: null, vehicle_type: null, rate_category: null, billing_type: billing, origin: null, destination: null,
});
const board = (name: string, trips: MonthlyBoardTrip[]): MonthlyBoardCompany => ({ customer: { id: name, name }, days: [{ date: '2026-11-11', trips }] });

describe('Home: Monthly | Extra', () => {
  const jdl = board('JDL', [
    trip('m1', '2026-11-11T08:00:00Z', 'Monthly', 'Completed'), // 11:00 Riyadh
    trip('m2', '2026-11-11T14:30:00Z', 'Monthly', 'InTransit'), // 17:30
    trip('m3', '2026-11-11T21:30:00Z', 'Monthly'),              // 00:30 next day → still this set
    trip('e1', '2026-11-11T06:00:00Z', 'Extra', 'Completed'),
    trip('e2', '2026-11-11T22:00:00Z', 'Extra'),                // 01:00 next day → tomorrow (calendar)
  ]);
  const imile = board('iMile', [trip('m4', '2026-11-11T09:00:00Z', 'Monthly'), trip('x', '2026-11-11T10:00:00Z', 'Extra', 'Cancelled')]);

  it('monthly sets per customer, after-midnight trucks kept in the set, most trucks first', () => {
    const sets = monthlySetSummaries([imile, jdl], '2026-11-11', TZ);
    assert.deepEqual(sets.map((x) => [x.customer.name, x.counts.total, x.counts.done, x.counts.running, x.afterMidnight]), [['JDL', 3, 1, 1, 1], ['iMile', 1, 0, 0, 0]]);
  });
  it('extra trips by calendar day, every customer, no cancelled ones', () => {
    assert.deepEqual(extraTripsOn([imile, jdl], '2026-11-11', TZ).map((t) => t.id), ['e1']);
    assert.deepEqual(extraTripsOn([imile, jdl], '2026-11-12', TZ).map((t) => t.id), ['e2']);
  });
  it('one customer only', () => {
    assert.deepEqual(extraTripsOn([imile, jdl], '2026-11-11', TZ, 'iMile').map((t) => t.id), []);
  });
});
