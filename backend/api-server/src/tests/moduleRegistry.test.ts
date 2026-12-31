import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUSINESS_PACKS, DEFAULT_MODULE_KEYS, MODULES, MODULE_KEYS, OPT_IN_MODULE_KEYS, checkModules, cleanModules, dependentsOf, isFeatureOn, packSelection, requirementsOf,
} from '@mercon/shared-types';

test('every module key has exactly one registry entry, and requirements point at real modules', () => {
  assert.deepEqual([...MODULES.map((m) => m.key)].sort(), [...MODULE_KEYS].sort());
  for (const m of MODULES) for (const r of m.requires ?? []) assert.ok(MODULE_KEYS.includes(r), `${m.key} requires unknown ${r}`);
});

test('defaults are unchanged for existing deployments: only job orders and driver leave are opt-in', () => {
  assert.deepEqual([...OPT_IN_MODULE_KEYS].sort(), ['driver-leave', 'job-orders']);
  assert.equal(DEFAULT_MODULE_KEYS.length, MODULE_KEYS.length - 2);
  assert.deepEqual(checkModules(DEFAULT_MODULE_KEYS), []);
});

test('core modules can not be off, and modules need their requirements', () => {
  const p = checkModules(DEFAULT_MODULE_KEYS.filter((k) => k !== 'trips' && k !== 'finance'));
  assert.ok(p.some((x) => x.key === 'trips' && x.kind === 'core-off'));
  const z = p.find((x) => x.key === 'zatca');
  assert.equal(z?.kind, 'missing-requirement');
  assert.deepEqual(z?.missing, ['finance']);
});

test('dependents and requirements follow the chain', () => {
  assert.deepEqual(dependentsOf('finance', DEFAULT_MODULE_KEYS).sort(), ['invoices', 'payroll', 'zatca']);
  assert.deepEqual(requirementsOf('job-orders').sort(), ['customers', 'trips']);
});

test('features are on unless their module is off or they are switched off', () => {
  assert.equal(isFeatureOn('trips:tracking-links', DEFAULT_MODULE_KEYS), true);
  assert.equal(isFeatureOn('trips:tracking-links', DEFAULT_MODULE_KEYS, ['trips:tracking-links']), false);
  assert.equal(isFeatureOn('expenses:fuel-log', DEFAULT_MODULE_KEYS.filter((k) => k !== 'expenses')), false);
});

test('every pack gives a valid set', () => {
  for (const pack of BUSINESS_PACKS) {
    const sel = packSelection(pack);
    assert.deepEqual(checkModules(sel.enabledModules), [], pack.key);
    assert.ok(sel.enabledModules.includes('recycle-bin'));
  }
  assert.ok(packSelection(BUSINESS_PACKS.find((p) => p.key === 'multi-service')!).enabledModules.includes('job-orders'));
});

test('a saved name that no longer exists does not block a change; a new unknown one does', () => {
  const saved = ['trips', 'rate-cards'];
  assert.deepEqual(cleanModules([...saved, 'learning'], saved), { modules: ['trips', 'learning'], unknown: [] });
  assert.deepEqual(cleanModules(['trips', 'nonsense'], saved).unknown, ['nonsense']);
});
