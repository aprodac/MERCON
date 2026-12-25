/** Run: npx tsx src/features/trips/edit/routePrice.test.ts */
declare const require: (m: string) => any; // node's test runner (this file runs under tsx)
const test = require('node:test');
const assert = require('node:assert/strict');
import { priceOfQuotation, quotationForRoute, routeKeyOf, type PriceQuotation } from './routePrice';

const lane = (to: string) => [{ sequence: 1, leg_index: 0, locationId: 'ruh' }, { sequence: 2, leg_index: 0, locationId: to }];
const q = (id: string, to: string, over: Partial<PriceQuotation> = {}): PriceQuotation =>
  ({ id, rate: 21000, operation_type: 'MONTHLY', line_type: 'SINGLE_TRIP', vehicle_class: '5 TON', stops: lane(to), ...over });
const all = [q('mak', 'mak', { rate: 46500 }), q('dwd10', 'dwd', { vehicle_class: '10 TON' }), q('dwd', 'dwd'), q('dwdX', 'dwd', { operation_type: 'Extra', rate: 900 })];
const stops = [{ leg_index: 0, locationId: 'ruh', name: 'Riyadh' }, { leg_index: 0, locationId: 'dwd', name: 'Ad Duwadimi' }];

test('the new route finds its own quotation, by billing and class', () => {
  assert.equal(quotationForRoute(all, { stops, type: 'MONTHLY', truckClass: '5 TON', lineType: 'SINGLE_TRIP' })?.id, 'dwd');
  assert.equal(quotationForRoute(all, { stops, type: 'EXTRA', truckClass: '5 TON', lineType: 'SINGLE_TRIP' })?.id, 'dwdX');
  assert.equal(quotationForRoute(all, { stops, type: 'EXTRA', truckClass: '20 TON', lineType: 'SINGLE_TRIP' }), null);
});
test('a round trip or a stop on the way is another route', () => {
  assert.equal(quotationForRoute(all, { stops: [...stops, { leg_index: 1, locationId: 'dwd', name: 'Ad Duwadimi' }, { leg_index: 1, locationId: 'ruh', name: 'Riyadh' }], type: 'MONTHLY', lineType: 'ROUND_TRIP' }), null);
  assert.equal(quotationForRoute(all, { stops: [stops[0], { leg_index: 0, locationId: 'afif', name: 'Afif' }, stops[1]], type: 'MONTHLY' }), null);
});
test("the trip's own quotation wins over another that also fits", () => {
  assert.equal(quotationForRoute([q('a', 'dwd'), q('b', 'dwd')], { stops, type: 'MONTHLY', currentId: 'b' })?.id, 'b');
});
test('a monthly rate gives one trip its share', () => {
  assert.equal(priceOfQuotation(all[2], 'MONTHLY'), 700);
  assert.equal(priceOfQuotation(all[3], 'EXTRA'), 900);
});
test('the route key moves only with the places', () => {
  assert.equal(routeKeyOf(stops), routeKeyOf(stops.map((s) => ({ ...s, name: `${s.name} ` }))));
  assert.notEqual(routeKeyOf(stops), routeKeyOf([stops[0], { ...stops[1], locationId: 'mak' }]));
});
