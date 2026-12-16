import test from 'node:test';
import assert from 'node:assert/strict';
import { driverSilence, silenceBeforeLast, stopsPastEnd } from '@mercon/shared-types';
import { driverEndTimeProblem, stopsAfterEndOf } from '../services/tripLifecycle';

// TRP-0509 (JDL, 16 Dec): offload 3 reached 15 Dec 17:14; the driver tapped "Riyadh" the next day at 13:53.
const t = (s: string) => `2026-12-${s}:00+03:00`;
const iso = (s: string) => new Date(t(s)).toISOString();
const stops = [
  { id: 'load', stop_sequence: 1, actual_arrival: t('15T09:00'), actual_departure: t('15T09:40') },
  { id: 'off3', stop_sequence: 2, actual_arrival: t('15T17:14'), actual_departure: null },
  { id: 'riyadh', stop_sequence: 3, actual_arrival: t('16T13:53'), actual_departure: t('16T13:55') },
];

test('move: the stop tapped after the new end moves back to it, earlier stops stay', () => {
  const c = stopsPastEnd(stops, t('15T17:14'), 'move');
  assert.equal(c.length, 1);
  assert.equal(c[0].stopId, 'riyadh');
  assert.deepEqual(c[0].arrival, { from: iso('16T13:53'), to: iso('15T17:14') });
  assert.deepEqual(c[0].departure, { from: iso('16T13:55'), to: iso('15T17:14') });
});

test('clear: a stop reached after the end loses both its times', () => {
  const c = stopsPastEnd(stops, t('15T17:14'), 'clear');
  assert.equal(c.length, 1);
  assert.equal(c[0].arrival?.to, null);
  assert.equal(c[0].departure?.to, null);
});

test('clear: a stop reached before the end but left after it only has "left" moved back', () => {
  const c = stopsPastEnd([{ id: 'a', actual_arrival: t('15T16:00'), actual_departure: t('15T19:00') }], t('15T17:00'), 'clear');
  assert.equal(c[0].arrival, null);
  assert.deepEqual(c[0].departure, { from: iso('15T19:00'), to: iso('15T17:00') });
});

test('nothing after the end: no change', () => {
  assert.deepEqual(stopsPastEnd(stops, t('16T14:00'), 'move'), []);
  assert.deepEqual(stopsPastEnd(stops, 'not a date', 'move'), []);
});

test('only move / clear are taken from a request', () => {
  assert.equal(stopsAfterEndOf('move'), 'move');
  assert.equal(stopsAfterEndOf('clear'), 'clear');
  assert.equal(stopsAfterEndOf('keep'), null);
  assert.equal(stopsAfterEndOf(undefined), null);
});

test('the long silence before the last tap is found (screenshot then nothing for 20 h)', () => {
  const times = [
    { at: iso('15T17:14'), what: 'off3' },
    { at: iso('15T17:19'), what: 'off3 screenshot' },
    { at: iso('16T13:53'), what: 'riyadh' },
    { at: iso('16T13:55'), what: 'riyadh left' },
  ];
  const g = silenceBeforeLast(times, 3 * 3600_000);
  assert.equal(g?.before.what, 'off3 screenshot');
  assert.equal(Math.round((g?.gapMs ?? 0) / 60_000), 20 * 60 + 34);
  assert.equal(silenceBeforeLast(times.slice(0, 2), 3 * 3600_000), null);
});

test('driver silence: 20 h with the next stop long overdue asks; a long drive on its planned time does not', () => {
  const now = Date.parse(t('16T13:53'));
  assert.ok(driverSilence(t('15T17:19'), t('16T02:00'), now));
  assert.equal(driverSilence(t('16T05:00'), t('16T13:00'), now), null);
  assert.equal(driverSilence(t('16T12:00'), null, now), null);
  assert.ok(driverSilence(t('16T05:00'), null, now));
});

test('a driver may end at the last update or later, never before a stop already tapped', () => {
  const now = new Date(t('16T13:53'));
  const trip = { actual_start: new Date(t('15T09:00')) };
  const rows = stops.slice(0, 2).map((s) => ({ actual_arrival: s.actual_arrival ? new Date(s.actual_arrival) : null, actual_departure: s.actual_departure ? new Date(s.actual_departure) : null }));
  assert.equal(driverEndTimeProblem(trip, rows, new Date(t('15T17:19')), now), null);
  assert.match(driverEndTimeProblem(trip, rows, new Date(t('15T12:00')), now) ?? '', /before your last stop/);
  assert.match(driverEndTimeProblem(trip, rows, new Date(t('16T15:00')), now) ?? '', /future/);
  assert.match(driverEndTimeProblem(trip, [], new Date(t('15T08:00')), now) ?? '', /before the trip started/);
});
