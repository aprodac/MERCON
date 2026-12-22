import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTransitRows, dayStartInZone, filterRows, groupRows, parseRange, summarize, type TripIn } from './transitDelayReport';

const H = 3_600_000;
const t0 = Date.parse('2026-11-16T03:00:00Z');

function trip(over: Partial<TripIn> & { id: string }, legs: Array<{ planH: number; actualH: number | null; from: string; to: string; leg?: number; reason?: string }>): TripIn {
  const stops: TripIn['stops'] = [];
  legs.forEach((l, i) => {
    const start = t0 + i * 24 * H;
    stops.push({ id: `${over.id}-a${i}`, stop_sequence: i * 2, leg_index: l.leg ?? 0, stop_type: 'Pickup', location_name: l.from, location_lat: null, location_lng: null, planned_arrival: new Date(start), actual_arrival: new Date(start), actual_departure: new Date(start + 0.5 * H) });
    stops.push({ id: `${over.id}-b${i}`, stop_sequence: i * 2 + 1, leg_index: l.leg ?? 0, stop_type: 'Dropoff', location_name: l.to, location_lat: null, location_lng: null, planned_arrival: new Date(start + l.planH * H), actual_arrival: l.actualH == null ? null : new Date(start + 0.5 * H + l.actualH * H), actual_departure: null, delay_reason: l.reason ?? null });
  });
  return {
    ref_id: over.id.toUpperCase(), awb_number: null, rate_category: 'SINGLE_TRIP', planned_start: new Date(t0), actual_start: new Date(t0),
    is_third_party: false, carrier_name: null, vehicle_type: '10 TON',
    customer: { id: 'c1', name: 'JDL' }, driver: { id: 'd1', first_name: 'Savab', last_name: 'Khan' }, vehicle: { id: 'v1', plate_number: '4207 ESA', capacity_kg: 10000 },
    subcontract: null, stops, ...over,
  };
}

test('a leg over its TT by more than the grace is late; within it is on time', () => {
  const rows = buildTransitRows([
    trip({ id: 'trp-1' }, [{ planH: 5.5, actualH: 6.03, from: 'Riyadh SC', to: 'Hofuf', reason: 'Traffic' }]),
    trip({ id: 'trp-2' }, [{ planH: 5.5, actualH: 5.68, from: 'Riyadh SC', to: 'Hofuf' }]),
  ], 'Mercon');
  const late = rows.find((r) => r.trip_ref === 'TRP-1')!;
  assert.equal(late.status, 'late');
  assert.equal(late.plan_min, 330);
  assert.equal(late.delay_min, 32);
  assert.equal(late.reason, 'Traffic');
  assert.equal(late.route, 'Riyadh SC → Hofuf');
  assert.equal(late.vendor, 'Mercon');
  assert.equal(rows.find((r) => r.trip_ref === 'TRP-2')!.status, 'on_time'); // 11 min ≤ 15 min grace
});

test('a leg not reached yet has no times and stays out of the averages', () => {
  const rows = buildTransitRows([trip({ id: 'trp-3' }, [{ planH: 5, actualH: null, from: 'A', to: 'B' }])], 'Mercon');
  assert.equal(rows[0].status, 'no_times');
  const s = summarize(rows);
  assert.equal(s.measured, 0);
  assert.equal(s.pct_late, null);
});

test('10 / 12 h duty trips have no legs', () => {
  assert.equal(buildTransitRows([trip({ id: 'trp-4', rate_category: '12_HRS' }, [{ planH: 5, actualH: 6, from: 'A', to: 'B' }])], 'M').length, 0);
});

test('third-party trips use the subcontract driver, truck and provider', () => {
  const [r] = buildTransitRows([trip({ id: 'trp-5', is_third_party: true, subcontract: { driverName: 'Ali', vehiclePlate: '1111 ABC', vehicleType: '5 TON', provider: { name: 'Horizon Hire' } } }, [{ planH: 3, actualH: 3, from: 'A', to: 'B' }])], 'Mercon');
  assert.equal(r.driver, 'Ali');
  assert.equal(r.vehicle, '1111 ABC');
  assert.equal(r.vendor, 'Horizon Hire');
  assert.equal(r.driver_id, null);
});

test('summary and roll-ups', () => {
  const rows = buildTransitRows([
    trip({ id: 'a' }, [{ planH: 5, actualH: 6, from: 'R', to: 'H' }]),
    trip({ id: 'b' }, [{ planH: 5, actualH: 5, from: 'R', to: 'H' }]),
    trip({ id: 'c', driver: { id: 'd2', first_name: 'Nadar', last_name: 'Khan' } }, [{ planH: 5, actualH: 7, from: 'R', to: 'D' }]),
  ], 'M');
  const s = summarize(rows);
  assert.equal(s.late, 2);
  assert.equal(s.measured, 3);
  assert.equal(s.pct_late, 66.7);
  assert.equal(s.avg_late_min, 90);
  assert.equal(s.worst?.delay_min, 120);
  const byDriver = groupRows(rows, 'driver');
  assert.equal(byDriver[0].label, 'Nadar Khan'); // same late count (1), higher share late (1 of 1)
  const savab = byDriver.find((g) => g.label === 'Savab Khan')!;
  assert.equal(savab.legs, 2);
  assert.equal(savab.late, 1);
  assert.equal(groupRows(rows, 'route').length, 2);
  assert.equal(filterRows(rows, { only_late: 'true' }).length, 2);
  assert.equal(filterRows(rows, { route: 'r → d' }).length, 1);
});

test('the window is whole days in the deployment zone', () => {
  assert.equal(dayStartInZone('2026-11-17', 'Asia/Riyadh').toISOString(), '2026-11-16T21:00:00.000Z');
  const { start, end } = parseRange({ startDate: '2026-11-01', endDate: '2026-11-17' }, 'Asia/Riyadh');
  assert.equal(start.toISOString(), '2026-10-31T21:00:00.000Z');
  assert.equal(end.toISOString(), '2026-11-17T20:59:59.999Z');
});

test('a round trip is one row: both legs together, late if either leg was late', () => {
  const rows = buildTransitRows([
    trip({ id: 'rt-1', rate_category: 'ROUND_TRIP' }, [
      { planH: 5, actualH: 6, from: 'Riyadh', to: 'Wadi Ad Dawasir', reason: 'Traffic' },
      { planH: 5, actualH: 5, from: 'Wadi Ad Dawasir', to: 'Riyadh', leg: 1 },
    ]),
  ], 'M');
  assert.equal(rows.length, 1);
  const [r] = rows;
  assert.equal(r.leg, 'round');
  assert.equal(r.route, 'Riyadh → Wadi Ad Dawasir → Riyadh');
  assert.equal(r.status, 'late');
  assert.equal(r.plan_min, 600);
  assert.equal(r.delay_min, 60);
  assert.equal(r.reason, 'Traffic');
  assert.equal(r.legs_detail?.length, 2);
  assert.equal(summarize(rows).legs, 1);
});

test('a round trip with the return leg still running is on the road, not finished', () => {
  const [r] = buildTransitRows([
    trip({ id: 'rt-2', rate_category: 'ROUND_TRIP' }, [
      { planH: 5, actualH: 5, from: 'Najran', to: 'Khamis Mushait' },
      { planH: 5, actualH: null, from: 'Khamis Mushait', to: 'Najran', leg: 1 },
    ]),
  ], 'M');
  assert.equal(r.status, 'no_times');
  assert.ok(r.departed_at);
  assert.equal(r.arrived_at, null);
  assert.equal(summarize([r]).measured, 0);
});
