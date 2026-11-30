import test from 'node:test';
import assert from 'node:assert/strict';
import { STARTER_CATALOGUE, checkSpecs, fieldDefSchema, normalizeFields, specsText } from './catalogue';

const defs = normalizeFields([
  { label: 'Package type', type: 'select', options: ['Box', 'Bag', ' Box '], required: true },
  { label: 'Weight', type: 'number', unit: 'kg', required: false },
  { label: 'Weight', type: 'number', required: false },
  { label: 'Fragile', type: 'yesno', required: true },
  { label: 'Ready on', type: 'date', required: false },
  { label: 'Notes', type: 'text', unit: 'kg', required: false },
] as any);

test('fields get unique keys; choices are cleaned; units only on numbers', () => {
  assert.deepEqual(defs.map((d) => d.key), ['package_type', 'weight', 'weight_2', 'fragile', 'ready_on', 'notes']);
  assert.deepEqual(defs[0].options, ['Box', 'Bag']);
  assert.equal(defs[1].unit, 'kg');
  assert.equal((defs[5] as any).unit, undefined);
  assert.throws(() => normalizeFields([{ label: 'Size', type: 'select', options: [], required: false }]), /give it at least one choice/);
});

test('answers are checked and stored with their labels', () => {
  const ok = checkSpecs(defs, { package_type: 'Box', weight: '1,200', fragile: 'yes', ready_on: '2026-12-01', extra: 'dropped' });
  assert.deepEqual(ok.problems, []);
  assert.deepEqual(ok.specs.map((s) => s.value), ['Box', 1200, null, true, '2026-12-01', null]);
  assert.equal(specsText(ok.specs), 'Package type: Box · Weight: 1,200 kg · Fragile: Yes · Ready on: 2026-12-01');
  const bad = checkSpecs(defs, { package_type: 'Crate', weight: 'heavy', ready_on: '1/12/2026' });
  assert.deepEqual(bad.problems, ['Package type: pick one of Box, Bag', 'Weight must be a number', 'Ready on must be a date']);
  // A required yes/no unanswered is simply "No"
  assert.equal(checkSpecs(defs, { package_type: 'Bag' }).problems.length, 0);
  assert.deepEqual(checkSpecs(defs, {}).problems, ['Package type is required']);
});

test('the starter catalogue is valid', () => {
  for (const s of STARTER_CATALOGUE) for (const t of s.types) normalizeFields(t.fields.map((f) => fieldDefSchema.parse(f)));
});

test('internal questions stay on the order but off the invoice; hints are kept', () => {
  const f = normalizeFields([
    { label: 'Crates', type: 'number', required: true, hint: '  Count after packing ', on_invoice: true },
    { label: 'Packer name', type: 'text', required: false, on_invoice: false },
  ] as any);
  assert.equal(f[0].hint, 'Count after packing');
  assert.equal(f[1].on_invoice, false);
  const { specs } = checkSpecs(f, { crates: '12', packer_name: 'Rafiq' });
  assert.equal(specsText(specs), 'Crates: 12 · Packer name: Rafiq');
  assert.equal(specsText(specs, { forInvoice: true }), 'Crates: 12');
  // Older orders (no flag) still print everything
  assert.equal(specsText([{ key: 'a', label: 'A', type: 'text', value: 'x' }], { forInvoice: true }), 'A: x');
});
