/** Run: npx tsx src/features/quotations/services/truckPrices.test.ts */
declare const require: (m: string) => any; // node's test runner (this file runs under tsx)
const test = require('node:test');
const assert = require('node:assert/strict');
import { pricesToSave, truckTypeName, trucksNeedingRate } from './truckPrices';

const p = (truck: string, rate = '', payout = '') => ({ truck, rate, payout });

test('an empty truck is skipped when another has a rate', () => {
  const all = [p('10 TON'), p('5 TON', '1327', '80')];
  assert.deepEqual(trucksNeedingRate(all), []);
  assert.deepEqual(pricesToSave(all).map((x) => x.truck), ['5 TON']);
});
test('nothing filled in asks for one rate', () => {
  assert.deepEqual(trucksNeedingRate([p('10 TON'), p('5 TON')]), ['10 TON']);
  assert.deepEqual(trucksNeedingRate([p('10 TON')]), ['10 TON']);
});
test('a payout with no rate, or a zero rate, still asks for the rate', () => {
  assert.deepEqual(trucksNeedingRate([p('10 TON', '1500'), p('5 TON', '', '80')]), ['5 TON']);
  assert.deepEqual(trucksNeedingRate([p('10 TON', '0'), p('5 TON', '900')]), ['10 TON']);
});
test('a typed truck type is written like the standard ones', () => {
  assert.equal(truckTypeName('15t'), '15 TON');
  assert.equal(truckTypeName(' 10ton '), '10 TON');
  assert.equal(truckTypeName('3 - 4 tons'), '3-4 TON');
  assert.equal(truckTypeName('20 ft'), '20 FEET');
  assert.equal(truckTypeName('Flat  bed'), 'FLAT BED');
  assert.equal(truckTypeName('   '), null);
});
