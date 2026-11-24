import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildQuotationFromSlot, buildStopsFromSlot, isRoundTrip, quotationStopKinds } from '@mercon/shared-types';

// Lazin, 5 Nov (#8127, #8135): a location added in Create trip showed as just "Stop" — the
// operator picks Load or Offload for it, and the trip, the quotation and the route all keep it.
describe('Load / Offload at a stop in between', () => {
  const slot = {
    origin: 'Jeddah', destination: 'At Taif',
    intermediateLocations: ['Makkah', 'Makkah 2'],
    intermediateStopTypes: ['Pickup' as const],
    returnIntermediateLocations: ['Bahra'],
    returnIntermediateStopTypes: ['Pickup' as const],
  };

  it('builds the trip stops with the chosen kind; unset stays Offload', () => {
    const stops = buildStopsFromSlot(slot, true);
    assert.deepEqual(stops.map((s) => [s.location_name, s.leg_index, s.stop_type]), [
      ['Jeddah', 0, 'Pickup'], ['Makkah', 0, 'Pickup'], ['Makkah 2', 0, 'Dropoff'], ['At Taif', 0, 'Dropoff'],
      ['At Taif', 1, 'Pickup'], ['Bahra', 1, 'Pickup'], ['Jeddah', 1, 'Dropoff'],
    ]);
  });

  it('a trip without kinds builds exactly as before (every stop in between an Offload)', () => {
    const stops = buildStopsFromSlot({ origin: 'A', destination: 'C', intermediateLocations: ['B'] }, false);
    assert.deepEqual(stops.map((s) => s.stop_type), ['Pickup', 'Dropoff', 'Dropoff']);
  });

  it('a quotation saved from the form keeps the kinds and gives them back', () => {
    const q = buildQuotationFromSlot({ ...slot, billingAmount: '499' }, { rateCategory: 'ROUND_TRIP' } as any) as { stops: any[] };
    assert.deepEqual(quotationStopKinds(q), [['Pickup', 'Dropoff'], ['Pickup']]);
  });

  it('a Load in between does not make a one-way trip a round trip', () => {
    const oneWay = buildStopsFromSlot({ origin: 'A', destination: 'C', intermediateLocations: ['B'], intermediateStopTypes: ['Pickup'] }, false);
    assert.equal(isRoundTrip({ rate_category: 'SINGLE_TRIP', stops: oneWay } as any), false);
  });

  it('an old trip saved without legs still reads a later Load as the way back', () => {
    const legacy = [{ stop_type: 'Pickup', location_name: 'A' }, { stop_type: 'Dropoff', location_name: 'B' }, { stop_type: 'Pickup', location_name: 'B' }, { stop_type: 'Dropoff', location_name: 'C' }];
    assert.equal(isRoundTrip({ stops: legacy } as any), true);
  });
});
