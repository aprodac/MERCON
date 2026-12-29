import test from 'node:test';
import assert from 'node:assert/strict';
import { generateRefId } from './refId';

const next = (refs: (string | null)[], opts = {}) => generateRefId('INV', async () => refs.map((ref_id) => ({ ref_id })), opts);

test('without a start, the lowest free number (as before)', async () => {
  assert.equal(await next([]), 'INV-0001');
  assert.equal(await next(['INV-0001', 'INV-0003']), 'INV-0002');
});
test('with a start, numbers continue from the old software', async () => {
  assert.equal(await next(['INV-0001', 'INV-0002'], { startAt: 209 }), 'INV-0209');
  assert.equal(await next(['INV-0002', 'INV-0209', 'INV-0210'], { startAt: 209 }), 'INV-0211');
});
test('a deleted draft above the start is filled, so there is no gap', async () => {
  assert.equal(await next(['INV-0209', 'INV-0211'], { startAt: 209 }), 'INV-0210');
});
test('yearly numbers and numbers longer than the padding', async () => {
  assert.equal(await next(['INV-0209'], { startAt: 209, year: true }), `INV-${new Date().getFullYear()}-0209`);
  assert.equal(await next([], { startAt: 12345 }), 'INV-12345');
});
