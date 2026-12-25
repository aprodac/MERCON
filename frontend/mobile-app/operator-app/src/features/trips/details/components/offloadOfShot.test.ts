/** Run: npx tsx src/features/trips/details/components/offloadOfShot.test.ts */
declare const require: (m: string) => any; // node's test runner (this file runs under tsx)
const test = require('node:test');
const assert = require('node:assert/strict');
import { offloadAfter, readOffload } from './offloadOfShot';

const st = (id: string, stop_type: string, location_name: string) => ({ id, stop_type, location_name });
const ruh = st('a', 'Pickup', 'Riyadh');
const dwd = st('b', 'Dropoff', 'Al Duwadimi');
const jed = st('c', 'Dropoff', 'Jeddah');
const doc = (stops: unknown[]) => [{ id: 'd', ai_extracted_json: { read: { app: 'x', confidence: 0.95, stops } } }] as any;
const line = (name: string, arrive_at: string | null, depart_at: string | null = null) => ({ name, arrive: null, depart: null, arrive_at, depart_at });

test('the load goes with the next offload', () => {
  assert.equal(offloadAfter(ruh, [ruh, dwd, jed], new Set())?.id, 'b');
});
test('an offload with its own screenshot is checked there', () => {
  assert.equal(offloadAfter(ruh, [ruh, dwd, jed], new Set(['b'])), null);
});
test('an offload, or no stop, has none', () => {
  assert.equal(offloadAfter(dwd, [ruh, dwd, jed], new Set()), null);
  assert.equal(offloadAfter(null, [ruh, dwd], new Set()), null);
});
test('TRP-0703: the offload time comes off its own line', () => {
  const docs = doc([line('Riyadh Sorting Center', '2026-12-24T21:07:00.000Z', '2026-12-24T21:09:00.000Z'), line('Al Duwadimi Station', '2026-12-25T01:31:00.000Z')]);
  assert.equal(readOffload(docs, ruh, dwd)?.at, '2026-12-25T01:31:00.000Z');
});
test('a screenshot with only the load gives no offload time', () => {
  assert.equal(readOffload(doc([line('Riyadh Sorting Center', '2026-12-24T21:07:00.000Z')]), ruh, dwd), null);
});
