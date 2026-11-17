import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dutyStopName, renumberDutyStops } from '@mercon/shared-types';

// Lazin, 14 Nov (#9581): "Load 1, Offload 1, Offload 2, Load 3, Offload 2" — the numbers must follow the order.
describe('duty stop names', () => {
  const st = (id: string, location_name: string | null) => ({ id, location_name });

  it('reads place and kind off a numbered name', () => {
    assert.deepEqual(dutyStopName('Riyadh load 3'), { place: 'Riyadh', word: 'load' });
    assert.deepEqual(dutyStopName('الرياض Offload 12'), { place: 'الرياض', word: 'offload' });
    assert.equal(dutyStopName('Riyadh'), null);
    assert.equal(dutyStopName('Load 1'), null);
  });

  it('recounts loads and offloads in stop order', () => {
    const out = renumberDutyStops([
      st('a', 'Riyadh load 1'), st('b', 'Riyadh offload 1'), st('c', 'Riyadh offload 2'), st('d', 'Riyadh load 3'), st('e', 'Riyadh offload 2'),
    ]);
    assert.deepEqual([...out], [['d', 'Riyadh load 2'], ['e', 'Riyadh offload 3']]);
  });

  it('counts over the whole duty, whatever the place is called, and leaves other names alone', () => {
    const out = renumberDutyStops([st('a', 'Riyadh load 4'), st('b', 'Jeddah'), st('c', 'Kharj load 7'), st('d', 'Riyadh load 9'), st('e', null)]);
    assert.deepEqual([...out], [['a', 'Riyadh load 1'], ['c', 'Kharj load 2'], ['d', 'Riyadh load 3']]);
  });

  // Lazin 16 Nov (#9778, TRP-0293): screenshots read as "Riyadh" and as "الرياض" each started at 1.
  it('counts "Riyadh" and "الرياض" as one run of numbers', () => {
    const out = renumberDutyStops([
      st('a', 'Riyadh load 1'), st('b', 'الرياض offload 1'), st('c', 'الرياض load 1'), st('d', 'Riyadh offload 1'), st('e', 'Riyadh load 2'),
    ]);
    assert.deepEqual([...out], [['c', 'الرياض load 2'], ['d', 'Riyadh offload 2'], ['e', 'Riyadh load 3']]);
  });

  it('returns nothing when the names are already right', () => {
    assert.equal(renumberDutyStops([st('a', 'Riyadh load 1'), st('b', 'Riyadh offload 1'), st('c', 'Riyadh load 2')]).size, 0);
  });
});
