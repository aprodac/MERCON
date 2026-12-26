/** Run: npx tsx src/features/trips/details/assignOption.test.ts */
declare const require: (m: string) => any; // node's assert (this file runs under tsx)
const assert = require('node:assert/strict');
import { arrivedTooEarly, assignState, checkedByText, uploadedByText } from './assignOption';

// A driver on another trip: pickable for a trip still to start, not for one on the road.
assert.equal(assignState('Available', true), null);
assert.deepEqual(assignState('OnTrip', false), { label: 'On a trip now', disabled: false });
assert.equal(assignState('OnTrip', true)!.disabled, true);
assert.equal(assignState('OffDuty', false)!.disabled, true);

assert.equal(uploadedByText([{}]), null);
assert.equal(uploadedByText([{ uploaded_by: { kind: 'driver', name: null } }, { uploaded_by: { kind: 'driver', name: null } }]), 'Uploaded by the driver');
assert.equal(uploadedByText([{ uploaded_by: { kind: 'driver', name: null } }, { uploaded_by: { kind: 'office', name: 'Thej' } }]), 'Uploaded by the driver and Thej');
assert.equal(checkedByText([{ time_checked_by: 'Thej' }, { time_checked_by: 'Thej' }, {}]), 'Thej');

// TRP-0603: reached 22:06, the stop before left 22:07.
const prev = { actual_arrival: '2026-12-22T19:06:00Z', actual_departure: '2026-12-22T19:07:00Z' };
assert.equal(arrivedTooEarly(prev, { actual_arrival: '2026-12-22T19:06:00Z' }), prev.actual_departure);
assert.equal(arrivedTooEarly(prev, { actual_arrival: '2026-12-22T19:07:00Z' }), null);
assert.equal(arrivedTooEarly(prev, { actual_arrival: null }), null);
assert.equal(arrivedTooEarly(undefined, { actual_arrival: '2026-12-22T19:06:00Z' }), null);
// TRP-0702: offloaded 18:26 (left saved 18:29), loading at the same place 18:27: nothing to fix.
const off = { actual_arrival: '2026-12-25T15:26:00Z', actual_departure: '2026-12-25T15:29:00Z' };
assert.equal(arrivedTooEarly(off, { actual_arrival: '2026-12-25T15:27:00Z' }, true), null);
assert.equal(arrivedTooEarly(off, { actual_arrival: '2026-12-25T15:20:00Z' }, true), off.actual_arrival);
console.log('assignOption ok');
