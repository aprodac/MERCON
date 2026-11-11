import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dutyEndsAt, tripWindow } from '@mercon/shared-types';

const H = 3_600_000;
const t = (iso: string) => new Date(iso).getTime();

// TestFlight 9 Nov: "Kashif started at 20:01, 10 hours duty, should end at 06:01 but shows 08:00".
describe('duty end', () => {
  it('a started duty ends at its real start + its hours', () => {
    assert.equal(dutyEndsAt({ actual_start: '2026-11-09T17:01:00Z', planned_start: '2026-11-09T19:00:00Z', planned_end: '2026-11-10T05:00:00Z' }, 10), '2026-11-10T03:01:00.000Z');
    assert.equal(dutyEndsAt({ actual_start: '2026-11-09T16:52:00Z', planned_end: '2026-11-10T05:00:00Z' }, 12), '2026-11-10T04:52:00.000Z');
  });
  it('not started: the planned start + its hours', () => {
    assert.equal(dutyEndsAt({ planned_start: '2026-11-09T19:00:00Z', planned_end: '2026-11-10T09:00:00Z' }, 10), '2026-11-10T05:00:00.000Z');
  });
  it('no start at all: the planned end', () => {
    assert.equal(dutyEndsAt({ planned_end: '2026-11-10T05:00:00Z' }, 10), '2026-11-10T05:00:00.000Z');
  });
});

// TestFlight 10 Nov: Safiullah's 10 h duty planned 17:30 started at 06:00 (ends 16:00); a 21:00 trip was refused.
describe('the hours a trip really takes', () => {
  const duty = { planned_start: '2026-11-10T14:30:00Z', planned_end: '2026-11-11T00:30:00Z', actual_start: '2026-11-10T03:00:00Z', rate_category: '10_HRS' };
  it('a duty started early ends early, so a 21:00 trip does not clash', () => {
    const w = tripWindow(duty)!;
    assert.equal(w.start, t('2026-11-10T03:00:00Z'));
    assert.equal(w.end, t('2026-11-10T13:00:00Z'));
    const next = t('2026-11-10T18:00:00Z');
    assert.ok(w.end < next);
  });
  it('a duty not started yet keeps its planned hours (still clashes at 21:00)', () => {
    const w = tripWindow({ ...duty, actual_start: null })!;
    assert.equal(w.end, t('2026-11-11T00:30:00Z'));
  });
  it('a started normal trip moves its planned end with its start', () => {
    const w = tripWindow({ planned_start: '2026-11-10T10:00:00Z', planned_end: '2026-11-10T20:00:00Z', actual_start: '2026-11-10T08:00:00Z' })!;
    assert.equal(w.end, t('2026-11-10T18:00:00Z'));
  });
  it('a finished trip ends at its real end; no plan = start + 8 h', () => {
    assert.equal(tripWindow({ planned_start: '2026-11-10T10:00:00Z', actual_start: '2026-11-10T10:00:00Z', actual_end: '2026-11-10T12:00:00Z' })!.end, t('2026-11-10T12:00:00Z'));
    assert.equal(tripWindow({ planned_start: '2026-11-10T10:00:00Z' })!.end, t('2026-11-10T10:00:00Z') + 8 * H);
    assert.equal(tripWindow({}), null);
  });
});
