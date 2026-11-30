import test from 'node:test';
import assert from 'node:assert/strict';
import { splitDetails, withDetails } from './invoiceLineText';

test('details go after the main text and come back out', () => {
  assert.equal(withDetails('10 TON RUH TO JED', ''), '10 TON RUH TO JED');
  assert.equal(withDetails('10 TON RUH TO JED', null), '10 TON RUH TO JED');
  const t = withDetails('Wooden crating · whole job', 'Crates: 12 · Fragile: Yes');
  assert.equal(t, 'Wooden crating · whole job — Crates: 12 · Fragile: Yes');
  assert.deepEqual(splitDetails(t), { main: 'Wooden crating · whole job', details: 'Crates: 12 · Fragile: Yes' });
  assert.deepEqual(splitDetails('10 TON RUH TO JED'), { main: '10 TON RUH TO JED', details: null });
});

test('long details are cut to a readable length', () => {
  const t = withDetails('X', 'a'.repeat(400));
  assert.ok(t.length < 200);
  assert.ok(t.endsWith('…'));
});
