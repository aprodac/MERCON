/**
 * Searching a truck on the Fleet map (TestFlight 25 Dec: "3078 not showing").
 * Run: npx tsx src/features/fleet/fleetSearch.test.ts
 */
declare const require: (m: string) => any; // node's assert (this file runs under tsx)
const assert = require('node:assert/strict');
import { emptyMapText, matchesQuery } from './fleetModel';
import type { LiveUnit } from '../../lib/operator';

const unit = (plate: string) => ({ key: plate, vehicle: { id: plate, plate_number: plate, ref_id: null }, driver: null, trip: null, position: null }) as unknown as LiveUnit;
const fleet = [unit('3078 DSA'), unit('VSA-3071'), unit('VSA-3079')];
const find = (q: string) => fleet.filter((u) => matchesQuery(u, q));

assert.deepEqual(find('3078').map((u) => u.key), ['3078 DSA']);
assert.equal(emptyMapText(find('3078'), '3078'), '3078 DSA has no location yet');
assert.equal(emptyMapText(find('VSA'), 'VSA'), '2 trucks found, none has a location yet');
assert.equal(emptyMapText(find('9999'), '9999'), 'No truck or driver matches “9999”');
assert.equal(emptyMapText([], ''), 'No trucks in this filter');
console.log('fleetSearch ok');
