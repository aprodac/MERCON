import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatTripStatusMessage, truckStandingAt } from '@mercon/shared-types';

// SHIPA TRP-0614 (owner, 22 Dec): reached Jeddah 09:36; the picture said "Arrives Jeddah in 1 min".
const riyadh = { name: 'Riyadh', actual_arrival: '2026-12-21T01:00:00Z', actual_departure: '2026-12-21T01:40:00Z' };
const jeddahOff = { name: 'Jeddah offload 1', actual_arrival: '2026-12-21T06:36:00Z', actual_departure: null };
const jeddahLoad = { name: 'Jeddah load 1', actual_arrival: null, actual_departure: null };
const back = { name: 'Riyadh', actual_arrival: null, actual_departure: null };

describe('truckStandingAt', () => {
  it('reached a stop and not left: standing there', () => {
    const r = truckStandingAt([riyadh, jeddahOff, jeddahLoad, back]);
    assert.equal(r?.index, 1);
    assert.equal(r?.at, '2026-12-21T06:36:00.000Z');
  });
  it('left it, next stop the same place within 1 km: still standing there', () => {
    const left = { ...jeddahOff, actual_departure: '2026-12-21T06:50:00Z' };
    assert.equal(truckStandingAt([riyadh, left, jeddahLoad, back], 0.1)?.index, 1);
    assert.equal(truckStandingAt([riyadh, left, jeddahLoad, back], 11), null);
    assert.equal(truckStandingAt([riyadh, left, jeddahLoad, back]), null);
  });
  it('on the road between places, not started, or at the last stop: not standing', () => {
    assert.equal(truckStandingAt([riyadh, { ...jeddahOff, actual_arrival: null }, back], 0.5), null);
    assert.equal(truckStandingAt([{ ...riyadh, actual_arrival: null, actual_departure: null }, back]), null);
    assert.equal(truckStandingAt([riyadh, { ...back, actual_arrival: '2026-12-21T09:00:00Z' }]), null);
  });
});

describe('status message when arrived', () => {
  it('says "Arrived at" with the time, no distance or ETA', () => {
    const text = formatTripStatusMessage({
      from: 'RUH', to: 'JED', status: 'InTransit', plate: 'USA-6010', driverName: 'Nouman',
      eta: { time: '10:00', minutes: 12, kmLeft: 11, to: 'Jeddah' },
      arrivedAt: { place: 'Jeddah', time: '09:36' },
    });
    assert.match(text, /Status: Arrived at JEDDAH · 09:36/);
    assert.doesNotMatch(text, /Distance left|ETA:|In Transit/);
  });
});
