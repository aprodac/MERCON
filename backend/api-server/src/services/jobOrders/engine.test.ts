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
