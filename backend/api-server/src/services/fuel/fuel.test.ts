import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimatedFuelCost, fuelAmount, fuelAmountMismatch, kmPerLitre, odometerGoesBack, pathKm } from '@mercon/shared-types';

test('amount is litres × price to the halala', () => {
  assert.equal(fuelAmount(212.4, 2.33), 494.89);
  assert.equal(fuelAmountMismatch(494.89, 212.4, 2.33), false);
  assert.equal(fuelAmountMismatch(549.89, 212.4, 2.33), true);
});

test('km per litre: odometer span over the litres before the last fill', () => {
  const r = kmPerLitre([
    { litres: 300, odometer_km: 120_000, day: '2026-11-01' },
    { litres: 280, odometer_km: 120_950, day: '2026-11-04' },
    { litres: 310, odometer_km: 121_900, day: '2026-11-08' },
  ]);
  // 1900 km over 300 + 280 L (the last fill is for the km after it)
  assert.deepEqual(r, { kmPerLitre: 3.28, km: 1900, litres: 580 });
  assert.equal(kmPerLitre([{ litres: 300, odometer_km: 120_000, day: '' }]), null);
  assert.equal(kmPerLitre([{ litres: 300, odometer_km: null, day: '' }, { litres: 200, odometer_km: null, day: '' }]), null);
});

test('odometer lower than the last reading is flagged', () => {
  assert.equal(odometerGoesBack(120_500, 121_000), true);
  assert.equal(odometerGoesBack(121_000.5, 121_000), false);
  assert.equal(odometerGoesBack(500, null), false);
});

test('GPS path km skips jitter and impossible jumps', () => {
  const t0 = Date.parse('2026-11-16T05:00:00Z');
  const pts = [
    { lat: 24.7, lng: 46.7, at: t0 },
    { lat: 24.70001, lng: 46.70001, at: t0 + 60_000 }, // jitter
    { lat: 24.8, lng: 46.7, at: t0 + 3_600_000 }, // ~11 km in an hour
    { lat: 21.5, lng: 39.2, at: t0 + 3_660_000 }, // Jeddah a minute later: a bad fix
    { lat: 24.9, lng: 46.7, at: t0 + 7_200_000 }, // ~11 km more
  ];
  const km = pathKm(pts);
  assert.ok(km > 21 && km < 24, `got ${km}`);
});

test('estimated fuel cost needs km, km/L and price', () => {
  assert.equal(estimatedFuelCost(300, 3, 2.33), 233);
  assert.equal(estimatedFuelCost(300, null, 2.33), null);
});
