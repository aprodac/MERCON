import test from 'node:test';
import assert from 'node:assert/strict';
import { creditNoteFigures, statusForBalance } from '../utils/creditNoteEngine';

test('VAT is worked out per line and totalled', () => {
  const f = creditNoteFigures([
    { description: 'Trip TRP-0199 cancelled', amount: 1000, tax_rate: 15 },
    { description: 'International leg', amount: 500, tax_rate: 0 },
  ]);
  assert.equal(f.subtotal, 1500);
  assert.equal(f.tax, 150);
  assert.equal(f.total, 1650);
  assert.equal(f.lines[1].tax_amount, 0);
});

test('rejects empty, zero and badly rated lines', () => {
  assert.throws(() => creditNoteFigures([]), /at least one line/);
  assert.throws(() => creditNoteFigures([{ description: 'x', amount: 0, tax_rate: 15 }]), /above zero/);
  assert.throws(() => creditNoteFigures([{ description: ' ', amount: 10, tax_rate: 15 }]), /description/);
  assert.throws(() => creditNoteFigures([{ description: 'x', amount: 10, tax_rate: 120 }]), /VAT rate/);
});

test('the invoice status follows its balance', () => {
  assert.equal(statusForBalance(0, 0, 1650), 'Paid');
  assert.equal(statusForBalance(500, 0, 1150), 'PartiallyPaid');
  assert.equal(statusForBalance(500, 0, 0), 'Issued');
  assert.equal(statusForBalance(500, 200, 0), 'PartiallyPaid');
});

test('a credit comes off what the invoice still owes; the rest is customer credit', async () => {
  const { splitCredit, creditableLeft } = await import('../utils/creditNoteEngine');
  assert.deepEqual(splitCredit(1150, 1150), { applied: 1150, remaining: 0 });
  // Paid invoice: everything becomes customer credit
  assert.deepEqual(splitCredit(575, 0), { applied: 0, remaining: 575 });
  // Part-paid: 300 still owed, 500 credited
  assert.deepEqual(splitCredit(500, 300), { applied: 300, remaining: 200 });
  // Can't credit more than was invoiced, less earlier credit notes
  assert.equal(creditableLeft(1150, 0), 1150);
  assert.equal(creditableLeft(1150, 1000), 150);
  assert.equal(creditableLeft(1150, 1200), 0);
});
