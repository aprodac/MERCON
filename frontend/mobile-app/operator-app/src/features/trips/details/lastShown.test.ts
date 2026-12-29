/** Run: npx tsx src/features/trips/details/lastShown.test.ts */
declare const require: (m: string) => any; // node's test runner (this file runs under tsx)
const test = require('node:test');
const assert = require('node:assert/strict');
import { endsAtLastShown, lastShown } from './lastShown';

const t = (hm: string) => `2026-12-26T${hm}:00.000Z`;
const now = Date.parse(t('11:26'));
const stop = (id: string, a: string | null, d: string | null = null, type = 'Pickup') => ({ id, stop_type: type, actual_arrival: a && t(a), actual_departure: d && t(d) });
const shot = (id: string, stop_id: string | null, at: string, o: { ok?: boolean; read?: string; sure?: number; office?: boolean } = {}) => ({
  id, file_url: id, status: o.ok ? 'Verified' : 'PendingReview',
  ai_extracted_json: { operation: 'log', log_entry: `${o.office ? 'office-' : 'e'}${id}`, stop_id, gps: { captured_at: t(at) },
    ...(o.read ? { read: { app: 'x', confidence: o.sure ?? 0.95, stops: [{ name: 'R', arrive: null, depart: null, arrive_at: t(o.read), depart_at: null }] } } : {}) },
});
const run = (stops: any[], docs: any[]) => { const r = lastShown(stops, docs, now, (s) => s.id); return r && [r.at.slice(11, 16), r.kind, r.by]; };

test('TRP-0673: a checked screenshot gives its checked time, not its upload time', () => {
  assert.deepEqual(run([stop('a', '00:25', '00:25')], [shot('1', 'a', '01:06', { ok: true })]), ['00:25', 'screenshot', 'checked']);
});
test('not checked yet: the time read off it, even when the stop still has the upload time', () => {
  assert.deepEqual(run([stop('a', '01:06')], [shot('1', 'a', '01:06', { read: '00:25' })]), ['00:25', 'screenshot', 'read']);
});
test('an unsure read is not used', () => {
  assert.deepEqual(run([stop('a', null)], [shot('1', 'a', '01:06', { read: '00:25', sure: 0.5 })]), ['01:06', 'screenshot', 'sent']);
});
test('screenshots sent together: an earlier one with no time does not bring its upload time', () => {
  assert.deepEqual(run([stop('a', null), stop('b', '00:25')], [shot('1', 'a', '01:05'), shot('2', 'b', '01:06', { ok: true })]), ['00:25', 'screenshot', 'checked']);
});
test('the last one has no time: when the driver sent it', () => {
  assert.deepEqual(run([stop('a', '00:25'), stop('b', null)], [shot('1', 'a', '00:30', { ok: true }), shot('2', 'b', '05:00')]), ['05:00', 'screenshot', 'sent']);
});
test('a photo the office added says nothing about the time', () => {
  assert.deepEqual(run([stop('a', '00:25')], [shot('1', 'a', '00:26', { ok: true }), shot('2', null, '09:00', { office: true })]), ['00:25', 'screenshot', 'checked']);
});
test('a later stop time wins; a time to come never does', () => {
  assert.deepEqual(run([stop('a', '00:25'), stop('b', '02:00')], [shot('1', 'a', '00:30', { ok: true })]), ['02:00', 'stop', null]);
  assert.equal(run([stop('a', '12:00')], []), null);
});
test('TRP-0728: leaving the loading stop is not offered as the end of a trip', () => {
  const stops = [stop('hail', '08:00', '08:11'), stop('qur', null, null, 'Dropoff')];
  const last = lastShown(stops, [], now, (s) => s.id);
  assert.equal(endsAtLastShown(last, stops, false), false);
  assert.equal(endsAtLastShown(last, stops, true), true); // a duty ends at its last update
  const reached = [stops[0], stop('qur', '10:00', null, 'Dropoff')];
  assert.equal(endsAtLastShown(lastShown(reached, [], now, (s) => s.id), reached, false), true);
  assert.equal(endsAtLastShown(null, stops, false), false);
});
