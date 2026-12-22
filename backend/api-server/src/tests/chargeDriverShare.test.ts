import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chargeDriverShare, sumDriverShares } from '../utils/tripFinancials';

test("the driver's part of a charge stays between 0 and the charge", () => {
  assert.equal(chargeDriverShare(300, 100), 100);
  assert.equal(chargeDriverShare(300, 450), 300);
  assert.equal(chargeDriverShare(300, -5), 0);
  assert.equal(chargeDriverShare(300, undefined), 0);
  assert.equal(chargeDriverShare(300, 'abc'), 0);
  assert.equal(chargeDriverShare(99.999, 33.333), 33.33);
});

test("drivers' parts add up across charges", () => {
  assert.equal(sumDriverShares([{ driver_share: 100 }, { driver_share: '50.5' }, {}]), 150.5);
  assert.equal(sumDriverShares([]), 0);
});
