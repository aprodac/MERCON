import test from 'node:test';
import assert from 'node:assert/strict';
import { placeMapStops } from '@mercon/shared-types';

type S = { id: string; lat: number | null; lng: number | null; precision?: string | null };
const pt = (s: S) => s;
const ids = (r: { placed: S[]; offMap: S[] }) => ({ placed: r.placed.map((s) => s.id), offMap: r.offMap.map((s) => s.id) });

test('placeMapStops', async (t) => {
  await t.test('a duty keeps its Riyadh stops and drops a region-centre pin far away', () => {
    const stops: S[] = [
      { id: '1', lat: 24.64, lng: 46.86, precision: 'EXACT' },
      { id: '2', lat: 24.69, lng: 46.88, precision: 'EXACT' },
      { id: '3', lat: 24.66, lng: 46.90, precision: 'APPROXIMATE' },
      { id: 'region', lat: 23.30, lng: 45.40, precision: 'APPROXIMATE' }, // "منطقة الرياض"
    ];
    assert.deepEqual(ids(placeMapStops(stops, pt, { duty: true })), { placed: ['1', '2', '3'], offMap: ['region'] });
  });

  await t.test('a long trip keeps its exact pins however far, and drops a stray guess', () => {
    const stops: S[] = [
      { id: 'ruh', lat: 24.71, lng: 46.67, precision: 'EXACT' },
      { id: 'jed', lat: 21.54, lng: 39.17, precision: 'EXACT' },
      { id: 'yemen', lat: 15.35, lng: 44.2, precision: 'UNKNOWN' },
      { id: 'jed-guess', lat: 21.49, lng: 39.19, precision: null },
    ];
    assert.deepEqual(ids(placeMapStops(stops, pt, { duty: false })), { placed: ['ruh', 'jed', 'jed-guess'], offMap: ['yemen'] });
  });

  await t.test('no coordinates or 0,0 are off the map; with no exact pin the guesses stay', () => {
    const stops: S[] = [
      { id: 'a', lat: null, lng: null },
      { id: 'b', lat: 0, lng: 0 },
      { id: 'c', lat: 21.5, lng: 39.2, precision: 'APPROXIMATE' },
      { id: 'd', lat: 24.7, lng: 46.7, precision: 'APPROXIMATE' },
    ];
    assert.deepEqual(ids(placeMapStops(stops, pt, { duty: false })), { placed: ['c', 'd'], offMap: ['a', 'b'] });
  });
});
