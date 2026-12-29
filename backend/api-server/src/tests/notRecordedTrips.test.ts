import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TripStatus } from '@prisma/client';
import { isNotRecorded, isOfferedToDriver, orderDriverOffers, recordedTimes } from '../services/notRecordedTrips';

const TZ = 'Asia/Riyadh';
// 9 Dec 2026, 10:00 in Riyadh (UTC+3).
const NOW = new Date('2026-12-09T07:00:00Z');
const t = (start: string | null, extra: Partial<{ status: TripStatus; actual_start: Date | null; driver_workflow_state: string | null; planned_end: Date | null }> = {}) => ({
  status: TripStatus.Scheduled, planned_start: start ? new Date(start) : null, planned_end: null, actual_start: null, driver_workflow_state: null, ...extra,
});

describe('isNotRecorded', () => {
  it('a never-started trip a day past its planned end is not recorded', () => {
    assert.equal(isNotRecorded(t('2026-12-06T05:00:00Z'), TZ, NOW), true);
    assert.equal(isNotRecorded(t('2026-12-08T06:59:00Z'), TZ, NOW), true); // 24 h 01 ago
  });
  it('a late-night trip stays the driver\'s past midnight (TRP-0597, 23:30 → 00:20)', () => {
    const now = new Date('2026-12-20T21:20:00Z'); // 00:20 on 21 Dec in Riyadh
    assert.equal(isNotRecorded(t('2026-12-20T20:30:00Z'), TZ, now), false); // 23:30 on 20 Dec
    assert.equal(isNotRecorded(t('2026-12-08T20:59:00Z'), TZ, NOW), false); // 23:59 yesterday, 10 h ago
    assert.equal(isNotRecorded(t('2026-12-09T03:00:00Z'), TZ, NOW), false);
  });
  it('counts from the planned end when there is one', () => {
    assert.equal(isNotRecorded(t('2026-12-07T05:00:00Z', { planned_end: new Date('2026-12-08T12:00:00Z') }), TZ, NOW), false);
  });
  it('a trip late to start (Delayed, never started) counts, a started one does not', () => {
    assert.equal(isNotRecorded(t('2026-12-06T05:00:00Z', { status: TripStatus.Delayed }), TZ, NOW), true);
    assert.equal(isNotRecorded(t('2026-12-06T05:00:00Z', { status: TripStatus.Delayed, actual_start: new Date('2026-12-06T06:00:00Z') }), TZ, NOW), false);
    assert.equal(isNotRecorded(t('2026-12-06T05:00:00Z', { driver_workflow_state: 'AT_PICKUP' }), TZ, NOW), false);
    assert.equal(isNotRecorded(t('2026-12-06T05:00:00Z', { driver_workflow_state: 'ASSIGNED' }), TZ, NOW), true);
  });
  it('finished trips and trips with no date are never listed', () => {
    assert.equal(isNotRecorded(t('2026-12-06T05:00:00Z', { status: TripStatus.Completed }), TZ, NOW), false);
    assert.equal(isNotRecorded(t('2026-12-06T05:00:00Z', { status: TripStatus.Cancelled }), TZ, NOW), false);
    assert.equal(isNotRecorded(t(null), TZ, NOW), false);
  });
});

describe('recordedTimes', () => {
  it('uses the planned start and end', () => {
    const r = recordedTimes({ planned_start: new Date('2026-12-06T05:00:00Z'), planned_end: new Date('2026-12-06T12:00:00Z') }, NOW)!;
    assert.equal(r.start.toISOString(), '2026-12-06T05:00:00.000Z');
    assert.equal(r.end.toISOString(), '2026-12-06T12:00:00.000Z');
  });
  it('without a planned end, the last stop planned arrival; else the start', () => {
    const stops = [{ planned_arrival: new Date('2026-12-06T07:00:00Z') }, { planned_arrival: new Date('2026-12-06T10:00:00Z') }, { planned_arrival: null }];
    assert.equal(recordedTimes({ planned_start: new Date('2026-12-06T05:00:00Z'), planned_end: null, stops }, NOW)!.end.toISOString(), '2026-12-06T10:00:00.000Z');
    assert.equal(recordedTimes({ planned_start: new Date('2026-12-06T05:00:00Z'), planned_end: null }, NOW)!.end.toISOString(), '2026-12-06T05:00:00.000Z');
  });
  it('never ends in the future or before it started', () => {
    assert.equal(recordedTimes({ planned_start: new Date('2026-12-08T05:00:00Z'), planned_end: new Date('2026-12-10T05:00:00Z') }, NOW)!.end.toISOString(), NOW.toISOString());
    assert.equal(recordedTimes({ planned_start: new Date('2026-12-06T05:00:00Z'), planned_end: new Date('2026-12-05T05:00:00Z') }, NOW)!.end.toISOString(), '2026-12-06T05:00:00.000Z');
  });
  it('no planned start, nothing to record', () => {
    assert.equal(recordedTimes({ planned_start: null, planned_end: null }, NOW), null);
  });
});

describe('what the driver is offered', () => {
  const none = { actual_arrival: null, actual_departure: null };
  const left = { actual_arrival: new Date('2026-12-27T11:00:00Z'), actual_departure: new Date('2026-12-27T11:11:00Z') };
  // TRP-0728: planned 27 Dec 11:00 to 22:00, GPS saw it leave Hail, app opened 29 Dec 00:34.
  const hail = { ...t('2026-12-27T08:00:00Z', { status: TripStatus.Delayed, planned_end: new Date('2026-12-27T19:00:00Z') }), id: 'hail', createdAt: new Date('2026-12-27T05:34:00Z') };
  const night = new Date('2026-12-28T21:34:00Z');

  it('a trip the truck is on stays with the driver; one never touched does not', () => {
    assert.equal(isOfferedToDriver({ ...hail, stops: [left, none] }, night), true);
    assert.equal(isOfferedToDriver({ ...hail, stops: [none, none] }, night), false);
    assert.equal(isNotRecorded(hail, TZ, night), true); // the office still sees it in Not recorded
  });
  it('for three days, not for ever', () => {
    assert.equal(isOfferedToDriver({ ...hail, stops: [left, none] }, new Date('2026-12-30T18:59:00Z')), true);
    assert.equal(isOfferedToDriver({ ...hail, stops: [left, none] }, new Date('2026-12-30T19:01:00Z')), false);
  });
  it('comes after today\'s trip and before tomorrow\'s', () => {
    const today = { ...t('2026-12-29T08:00:00Z'), id: 'today', createdAt: new Date('2026-12-28T00:00:00Z') };
    const tomorrow = { ...t('2026-12-30T08:00:00Z'), id: 'tomorrow', createdAt: new Date('2026-12-26T00:00:00Z') };
    assert.deepEqual(orderDriverOffers([tomorrow, hail, today], TZ, night).map((x) => x.id), ['today', 'hail', 'tomorrow']);
    assert.deepEqual(orderDriverOffers([tomorrow, hail], TZ, night).map((x) => x.id), ['hail', 'tomorrow']);
  });
});
