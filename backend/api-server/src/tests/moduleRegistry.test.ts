import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUSINESS_PACKS, BUSINESS_PACK_KEYS, DEFAULT_MODULE_KEYS, MODULES, MODULE_KEYS, OPT_IN_MODULE_KEYS, checkModules, dependentsOf, isFeatureOn, packExperience, packSelection, requirementsOf,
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
  assert.deepEqual(dependentsOf('finance', DEFAULT_MODULE_KEYS).sort(), ['invoices', 'zatca']);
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

test('every pack has a key the settings accept, and a layout', () => {
  assert.deepEqual(BUSINESS_PACKS.map((p) => p.key).sort(), [...BUSINESS_PACK_KEYS].sort());
  for (const p of BUSINESS_PACKS) assert.ok(packExperience(p.key, packSelection(p).enabledModules).createLabel, p.key);
});

test('pack layout: orders first only while job orders is on; no pack = trips first (as before)', () => {
  const ms = BUSINESS_PACKS.find((p) => p.key === 'multi-service')!;
  const on = packSelection(ms).enabledModules;
  assert.equal(packExperience('multi-service', on).create, 'order');
  assert.equal(packExperience('multi-service', on).workTab, 'orders');
  assert.equal(packExperience('multi-service', on.filter((k) => k !== 'job-orders')).create, 'trip');
  assert.equal(packExperience('multi-service', null).create, 'trip');
  assert.equal(packExperience('contract', on).create, 'trip');
  assert.equal(packExperience(null, on).create, 'trip');
  assert.equal(packExperience('nonsense', on).pack, null);
});

test('each pack has its own layout; Contract and no pack keep the usual menu order', () => {
  const on = (k: string) => packSelection(BUSINESS_PACKS.find((p) => p.key === k)!).enabledModules;
  const exp = (k: string) => packExperience(k, on(k));
  assert.deepEqual(exp('contract').menuFirst, []);
  assert.deepEqual(packExperience(null, on('contract')).home, exp('contract').home);
  assert.ok(exp('contract').home.includes('monthly'));
  assert.ok(!exp('long-haul').home.includes('monthly'));
  assert.deepEqual(exp('long-haul').menuFirst.slice(0, 2), ['trips', 'quotations']);
  assert.equal(exp('equipment').firstService, 'Equipment');
  assert.equal(exp('equipment').home[1], 'orders');
  assert.equal(exp('multi-service').home[1], 'orders');
  // Every lead page and Home section of a pack is one its modules allow.
  for (const p of BUSINESS_PACKS) {
    const e = exp(p.key);
    for (const m of e.menuFirst) assert.ok(on(p.key).includes(m), `${p.key}: ${m} is off`);
    if (e.home.includes('orders') || e.home.includes('work')) assert.ok(on(p.key).includes('job-orders'), p.key);
  }
  // Orders-first without Job orders: no Orders page or section, + makes a trip.
  const eq = packExperience('equipment', on('equipment').filter((k) => k !== 'job-orders'));
  assert.equal(eq.create, 'trip');
  assert.ok(!eq.home.includes('orders') && !eq.menuFirst.includes('job-orders'));
  assert.ok(!eq.home.includes('work'));
  assert.equal(eq.words.liveTitle, 'Live trips');
  assert.equal(eq.firstService, null);
});

test('words follow the kind of company: orders-first says trucks and orders, trips-first keeps its words', () => {
  const on = (k: string) => packSelection(BUSINESS_PACKS.find((p) => p.key === k)!).enabledModules;
  const exp = (k: string) => packExperience(k, on(k));
  assert.equal(exp('contract').words.liveTitle, 'Live trips');
  assert.equal(exp('contract').words.searchRoute, '/trips');
  assert.equal(exp('long-haul').words.soonTitle, 'Starting soon');
  assert.equal(exp('multi-service').words.liveTitle, 'Trucks on the road');
  assert.equal(exp('multi-service').words.searchRoute, '/orders');
  assert.equal(exp('equipment').words.soonTitle, 'Trips starting soon');
  assert.deepEqual(exp('multi-service').home.slice(0, 3), ['needs', 'orders', 'work']);
  assert.ok(exp('equipment').home.includes('work'));
  for (const k of ['contract', 'long-haul', 'core']) assert.ok(!exp(k).home.includes('work'), k);
  // Same object for the same layout, so it can sit in a hook's dependencies.
  assert.equal(exp('multi-service').words, exp('equipment').words);
});
