/** Run: npx tsx src/lib/wayOut.test.ts */
declare const require: (m: string) => any; // node's test runner (this file runs under tsx)
const test = require('node:test');
const assert = require('node:assert/strict');
import { wayOut } from './wayOut';

const run = (s: string, roundTrip = true) =>
  wayOut(s.split(' ').map((x) => ({ name: x.split(':')[0], leg: Number(x.split(':')[1] ?? 0) })), { leg: (x) => x.leg, name: (x) => x.name, roundTrip })
    .map((x) => x.name).join(' ');

test('the return leg is left out', () => assert.equal(run('Riyadh HBT HBT:1 Riyadh:1'), 'Riyadh HBT'));
test('older round trips with every stop on one leg', () => {
  assert.equal(run('Riyadh HBT HBT Riyadh'), 'Riyadh HBT');
  assert.equal(run('Riyadh HBT Riyadh'), 'Riyadh HBT');
  assert.equal(run('Riyadh Hail HBT Hail Riyadh'), 'Riyadh Hail HBT');
  assert.equal(run('Riyadh Hail HBT Riyadh'), 'Riyadh Hail HBT');
});
test('other routes stay as they are', () => {
  assert.equal(run('Riyadh Hail Riyadh', false), 'Riyadh Hail Riyadh');
  assert.equal(run('Riyadh Riyadh'), 'Riyadh Riyadh');
  assert.equal(run('Riyadh Jeddah'), 'Riyadh Jeddah');
});
