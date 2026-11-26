import test from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import { sanitizeMetadata } from '../services/auditService';

test('money amounts and dates are stored as plain values, secrets are redacted', () => {
  const out = sanitizeMetadata({
    amount: new Prisma.Decimal('5750.00'),
    at: new Date('2026-11-26T10:00:00Z'),
    payment: { amount: new Prisma.Decimal('12.5'), password: 'x' },
    list: [1, 2],
  })!;
  assert.equal(Number(out.amount), 5750);
  assert.equal(out.at, '2026-11-26T10:00:00.000Z');
  assert.equal(Number(out.payment.amount), 12.5);
  assert.equal(out.payment.password, '[REDACTED]');
  assert.deepEqual(out.list, [1, 2]);
  // Nothing left that the database can't store
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(out)));
  assert.ok(!JSON.stringify(out).includes('constructor'));
});
