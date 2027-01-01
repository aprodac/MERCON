import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { quotedTripPrice, repriceTrip, type RepriceTrip } from '../services/quotationReprice';

const q = { rate: 24450, driver_payout: 190, pricing_basis: 'PER_MONTH', operation_type: 'MONTHLY', trips_per_truck_month: 15 };
const trip = (o: Partial<RepriceTrip> = {}): RepriceTrip => ({ billing_amount: 1500, driver_payout: 150, co_driver_payout: 0, co_driver_id: null, is_third_party: false, settled: false, charges: [], ...o });

describe('quotedTripPrice', () => {
  it('a monthly rate is shared over the trips a month; a trip rate is the rate', () => {
    assert.equal(quotedTripPrice(q), 1630);
    assert.equal(quotedTripPrice({ ...q, pricing_basis: 'PER_TRIP' }), 24450);
    assert.equal(quotedTripPrice({ ...q, pricing_basis: null, trips_per_truck_month: null }), 815);
    assert.equal(quotedTripPrice({ ...q, pricing_basis: null, operation_type: 'EXTRA' }), 24450);
  });
});

describe('repriceTrip', () => {
  it('gives the new price and pay', () => {
    const c = repriceTrip(q, [150], trip());
    assert.deepEqual([c.price, c.pay, c.write], [{ from: 1500, to: 1630 }, { from: 150, to: 190 }, { driver_payout: 190, co_driver_payout: 0 }]);
  });
  it('nothing to change on a trip that has them already, or one with no price', () => {
    const c = repriceTrip(q, [150], trip({ billing_amount: 1630, driver_payout: 190 }));
    assert.deepEqual([c.price, c.pay, c.payKept], [null, null, null]);
    assert.deepEqual(repriceTrip(q, [], trip({ billing_amount: null })).price, { from: null, to: 1630 });
  });
  it("keeps the driver's part of extra charges on top", () => {
    assert.deepEqual(repriceTrip(q, [150], trip({ driver_payout: 200, charges: [{ driver_share: 50 }] })).write, { driver_payout: 240, co_driver_payout: 0 });
  });
  it('splits between two drivers as a new trip does; an uneven split was set by hand', () => {
    assert.deepEqual(repriceTrip(q, [150], trip({ driver_payout: 75, co_driver_payout: 75, co_driver_id: 'x' })).write, { driver_payout: 95, co_driver_payout: 95 });
    assert.equal(repriceTrip(q, [150], trip({ driver_payout: 100, co_driver_payout: 50, co_driver_id: 'x' })).payKept, 'own');
  });
  it('pay that is settled, set for that trip, or a 3PL cost stays; the price still changes', () => {
    for (const [t, why] of [[trip({ settled: true }), 'settled'], [trip({ driver_payout: 300 }), 'own'], [trip({ is_third_party: true }), null]] as const) {
      const c = repriceTrip(q, [150], t);
      assert.deepEqual([c.pay, c.write, c.payKept, c.price?.to], [null, null, why, 1630]);
    }
    assert.equal(repriceTrip({ ...q, driver_payout: null }, [150], trip()).pay, null);
  });
});
