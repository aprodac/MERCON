import test from 'node:test';
import assert from 'node:assert/strict';
import { lineProgress, orderStatus, plannedMoney, routeLabel, sumTrips, tripBodyFor, tripStart, type TripBodyLine } from './engine';

test('planned money: own fleet costs driver pay, a partner line costs the partner', () => {
  const own = plannedMoney({ quantity: 3, unit_price: 1500, driver_payout: 300, unit_cost: null, fulfilment: 'OwnFleet' });
  assert.deepEqual([own.price, own.cost, own.margin, own.margin_pct], [4500, 900, 3600, 80]);
  const partner = plannedMoney({ quantity: 1, unit_price: 2000, driver_payout: 300, unit_cost: 580, fulfilment: 'ThirdParty' });
  assert.deepEqual([partner.driver_pay, partner.subcontract, partner.margin], [0, 580, 1420]);
});

test('trip money adds up and leaves cancelled trips out', () => {
  const m = sumTrips([
    { status: 'Completed', price: 1500, driverPay: 300, subcontract: 0, expenses: 120 },
    { status: 'Cancelled', price: 1500, driverPay: 300, subcontract: 0, expenses: 0 },
    { status: 'Scheduled', price: 2000, driverPay: 0, subcontract: 580, expenses: 0 },
  ]);
  assert.deepEqual([m.price, m.cost, m.margin], [3500, 1000, 2500]);
});

test('order status follows the trips once confirmed', () => {
  const none = lineProgress(3, []);
  assert.equal(none.missing, 3);
  assert.equal(orderStatus('Confirmed', [lineProgress(3, ['Scheduled', 'Scheduled', 'Scheduled'])]), 'Confirmed');
  assert.equal(orderStatus('Confirmed', [lineProgress(3, ['InTransit', 'Scheduled', 'Scheduled'])]), 'InProgress');
  assert.equal(orderStatus('Confirmed', [lineProgress(2, ['Completed', 'Invoiced', 'Cancelled'])]), 'Completed');
  // a missing trip keeps it open even when the rest are done
  assert.equal(orderStatus('Confirmed', [lineProgress(3, ['Completed', 'Completed'])]), 'InProgress');
  assert.equal(orderStatus('Draft', [lineProgress(3, ['Completed'])]), 'Draft');
  assert.equal(orderStatus('Cancelled', []), 'Cancelled');
});

test('trips of a line start one interval apart', () => {
  const first = new Date('2026-11-26T05:00:00Z');
  assert.equal(tripStart(first, 0, 24).toISOString(), '2026-11-26T05:00:00.000Z');
  assert.equal(tripStart(first, 2, 24).toISOString(), '2026-11-28T05:00:00.000Z');
  assert.equal(tripStart(first, 2, 0).toISOString(), '2026-11-26T05:00:00.000Z');
});

const line = (p: Partial<TripBodyLine>): TripBodyLine => ({
  quantity: 2, unit_price: 1500, driver_payout: 300, unit_cost: null, fulfilment: 'OwnFleet',
  quotationId: 'q1', vehicle_type: '10 TON', line_type: 'Single Trip', billing_type: 'Extra', providerId: null,
  planned_start: new Date('2026-11-26T05:00:00Z'), interval_hours: 24, duration_hours: 10,
  stops: [
    { stop_type: 'Pickup', leg_index: 0, location_id: 'l1', location_name: 'Riyadh', lat: 24.7, lng: 46.7 },
    { stop_type: 'Dropoff', leg_index: 0, location_id: 'l2', location_name: 'Jeddah', lat: 21.5, lng: 39.2 },
  ],
  ...p,
});

test('the create-trip body carries price, driver pay, schedule and stops', () => {
  const b = tripBodyFor('c1', line({}), 1) as any;
  assert.equal(b.customer_id, 'c1');
  assert.equal(b.quotation_id, 'q1');
  assert.equal(b.billing_amount, 1500);
  assert.equal(b.trip_charges, 300);
  assert.equal(b.is_third_party, undefined);
  assert.equal(b.planned_start, '2026-11-27T05:00:00.000Z');
  assert.equal(b.planned_end, '2026-11-27T15:00:00.000Z');
  assert.deepEqual(b.stops.map((s: any) => [s.stop_sequence, s.stop_type, s.location_id]), [[1, 'Pickup', 'l1'], [2, 'Dropoff', 'l2']]);
});

test('a partner line makes a third-party trip with the partner cost', () => {
  const b = tripBodyFor('c1', line({ fulfilment: 'ThirdParty', providerId: 'p1', unit_cost: 580 }), 0) as any;
  assert.equal(b.is_third_party, true);
  assert.equal(b.third_party_provider_id, 'p1');
  assert.equal(b.third_party_cost, 580);
  assert.equal(b.trip_charges, 0);
});

test('route label goes from first pickup to last drop-off', () => {
  assert.equal(routeLabel(line({}).stops), 'Riyadh → Jeddah');
  assert.equal(routeLabel([]), null);
});

import { nextFutureStart, plannedUnitsOf, unitsFromTimes, wantedFor, workMoney, workPlannedEnd } from './engine';

test('equipment and manpower are priced per hour / day / job times headcount', () => {
  const crane = plannedMoney({ service: 'Equipment', quantity: 2, rate_unit: 'Hour', planned_units: 8, unit_price: 500, driver_payout: null, unit_cost: 300, fulfilment: 'OwnFleet' });
  assert.deepEqual([crane.price, crane.operating, crane.subcontract, crane.margin], [8000, 4800, 0, 3200]);
  const labour = plannedMoney({ service: 'Manpower', quantity: 10, rate_unit: 'Day', planned_units: 2, unit_price: 200, driver_payout: null, unit_cost: 120, fulfilment: 'ThirdParty' });
  assert.deepEqual([labour.price, labour.subcontract, labour.operating, labour.margin], [4000, 2400, 0, 1600]);
  const job = plannedMoney({ service: 'Equipment', quantity: 1, rate_unit: 'Job', planned_units: null, unit_price: 4500, driver_payout: null, unit_cost: 2100, fulfilment: 'OwnFleet' });
  assert.deepEqual([job.price, job.cost], [4500, 2100]);
  assert.equal(plannedUnitsOf({ rate_unit: 'Job', planned_units: 7 }), 1);
});

test('a work entry bills its actual units once entered, else the plan; cancelled work is free', () => {
  const line = { service: 'Manpower' as const, quantity: 10, rate_unit: 'Hour' as const, planned_units: 8, unit_price: 25, driver_payout: null, unit_cost: 15, fulfilment: 'OwnFleet' as const };
  assert.equal(workMoney(line, { status: 'Planned', headcount: 10, actual_units: null }).price, 2000);
  const done = workMoney(line, { status: 'Done', headcount: 10, actual_units: 9.5 });
  assert.deepEqual([done.price, done.operating, done.status], [2375, 1425, 'Completed']);
  assert.equal(sumTrips([workMoney(line, { status: 'Cancelled', headcount: 10, actual_units: null })]).price, 0);
});

test('units from times: quarter hours, started days', () => {
  const s = new Date('2026-11-26T08:00:00Z');
  assert.equal(unitsFromTimes('Hour', s, new Date('2026-11-26T16:20:00Z')), 8.25);
  assert.equal(unitsFromTimes('Day', s, new Date('2026-11-26T16:00:00Z')), 1);
  assert.equal(unitsFromTimes('Day', s, new Date('2026-11-28T09:00:00Z')), 3);
  assert.equal(unitsFromTimes('Job', s, new Date('2026-11-28T09:00:00Z')), 1);
  assert.equal(workPlannedEnd(s, 'Hour', 8, null)?.toISOString(), '2026-11-26T16:00:00.000Z');
  assert.equal(workPlannedEnd(s, 'Day', 2, null)?.toISOString(), '2026-11-28T08:00:00.000Z');
  assert.equal(workPlannedEnd(s, 'Job', null, null), null);
});

test('a manpower line is one crew; extra shifts must finish too', () => {
  assert.equal(wantedFor('Manpower', 10), 1);
  assert.equal(wantedFor('Equipment', 2), 2);
  const p = lineProgress(1, ['Completed', 'InTransit']);
  assert.deepEqual([p.wanted, p.done, p.missing], [2, 1, 0]);
  assert.equal(orderStatus('Confirmed', [p]), 'InProgress');
});

test('repeating an order moves past starts to the next day at the same time', () => {
  const now = new Date('2026-11-26T10:00:00Z');
  assert.equal(nextFutureStart(new Date('2026-11-20T05:00:00Z'), now).toISOString(), '2026-11-27T05:00:00.000Z');
  assert.equal(nextFutureStart(new Date('2026-12-01T05:00:00Z'), now).toISOString(), '2026-12-01T05:00:00.000Z');
});

import { cleanAssignments, internalClashes, tripWindow } from './engine';

test('picked drivers go on the right trips; empty picks are dropped', () => {
  assert.equal(cleanAssignments([{}, { driver_id: null }], 2), null);
  const a = cleanAssignments([{ driver_id: 'd1', vehicle_id: 'v1' }, { driver_id: 'd2', co_driver_id: 'd2' }, { driver_id: 'd3' }], 2)!;
  assert.equal(a.length, 2);
  assert.equal(a[1].co_driver_id, null); // a driver can't be their own co-driver
  const l = line({ assignments: a });
  assert.equal((tripBodyFor('c1', l, 0) as any).driver_id, 'd1');
  assert.equal((tripBodyFor('c1', l, 0) as any).vehicle_id, 'v1');
  assert.equal((tripBodyFor('c1', l, 1) as any).driver_id, 'd2');
  assert.equal((tripBodyFor('c1', l, 2) as any).driver_id, undefined); // no pick: left for dispatch
  assert.equal((tripBodyFor('c1', line({ assignments: a, fulfilment: 'ThirdParty' }), 0) as any).driver_id, undefined);
});

test('one driver on two overlapping trips of the same order is a clash', () => {
  const first = new Date('2026-11-27T05:00:00Z');
  const w0 = tripWindow(first, 0, 0, 10);
  const w1 = tripWindow(first, 1, 24, null);
  assert.equal(w0.end.toISOString(), '2026-11-27T15:00:00.000Z');
  assert.equal(w1.end.toISOString(), '2026-11-28T09:00:00.000Z'); // no hours given: 4 h
  const slot = (n: number, start: Date, end: Date, d: string, v: string | null) => ({ line_no: 1, trip_number: n, start, end, driverIds: [d], vehicleId: v });
  assert.equal(internalClashes([slot(1, w0.start, w0.end, 'd1', 'v1'), slot(2, w0.start, w0.end, 'd1', 'v2')])[0].by, 'driver');
  assert.equal(internalClashes([slot(1, w0.start, w0.end, 'd1', 'v1'), slot(2, w0.start, w0.end, 'd2', 'v1')])[0].by, 'truck');
  assert.equal(internalClashes([slot(1, w0.start, w0.end, 'd1', 'v1'), slot(2, w1.start, w1.end, 'd1', 'v1')]).length, 0);
});

import { dueDateFromTerms, workInvoiceLine } from './engine';

test('a finished machine or crew becomes one invoice line', () => {
  const crane = workInvoiceLine({ service: 'Equipment', resource_type: 'Crane 50 TON', site_name: 'Jeddah – Site A', rate_unit: 'Hour', planned_units: 8, unit_price: 500 },
    { headcount: 1, actual_units: 8.25, resource_label: 'CR-50-07', reference: 'TS-5521' });
  assert.deepEqual(crane, { description: 'Crane 50 TON · 8.25 h', details: 'Jeddah – Site A · CR-50-07 · TS-5521', quantity: 8.25, rate: 500 });
  const crew = workInvoiceLine({ service: 'Manpower', resource_type: 'Labourer', site_name: null, rate_unit: 'Day', planned_units: 2, unit_price: 200 },
    { headcount: 12, actual_units: null, resource_label: null, reference: null });
  assert.deepEqual(crew, { description: 'Labourer · 2 days × 12 people', details: '', quantity: 24, rate: 200 });
  const job = workInvoiceLine({ service: 'Equipment', resource_type: 'Low-bed trailer', site_name: null, rate_unit: 'Job', planned_units: null, unit_price: 4500 },
    { headcount: 1, actual_units: 3, resource_label: null, reference: null });
  assert.equal(job.quantity, 1);
});

test('due date follows the customer payment terms', () => {
  const d = new Date('2026-11-26T09:00:00Z');
  assert.equal(dueDateFromTerms('net30', d)?.toISOString(), '2026-12-26T09:00:00.000Z');
  assert.equal(dueDateFromTerms('Net 45', d)?.toISOString(), '2027-01-10T09:00:00.000Z');
  assert.equal(dueDateFromTerms('due_on_receipt', d)?.toISOString(), d.toISOString());
  assert.equal(dueDateFromTerms(null, d), null);
  assert.equal(dueDateFromTerms('end of month', d), null);
});

test('signed timesheets replace the planned units and cost of a work entry', () => {
  const line = { service: 'Manpower' as const, quantity: 2, rate_unit: 'Hour' as const, planned_units: 10, unit_price: 35, unit_cost: 20, fulfilment: 'ThirdParty' as const, driver_payout: null };
  const m = workMoney(line as any, { status: 'InProgress', headcount: 2, actual_units: null, sheet: { units: 17.5, cost: 350 } });
  assert.equal(m.price, 612.5);
  assert.equal(m.subcontract, 350);
  const inv = workInvoiceLine({ service: 'Manpower', resource_type: 'Labourer', site_name: 'Site A', rate_unit: 'Hour', planned_units: 10, unit_price: 35 },
    { headcount: 2, actual_units: null, resource_label: null, reference: null }, { units: 17.5, days_signed: 1, people_text: 'Suresh Kumar 9 h · Ali 8.5 h' });
  assert.equal(inv.quantity, 17.5);
  assert.match(inv.description, /17.5 h · 1 signed timesheet$/);
  assert.match(inv.details, /Suresh Kumar 9 h/);
});
