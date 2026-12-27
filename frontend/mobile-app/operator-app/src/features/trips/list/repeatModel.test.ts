/** Run: npx tsx src/features/trips/list/repeatModel.test.ts */
declare const require: (m: string) => any; // node's assert (this file runs under tsx)
const assert = require('node:assert/strict');
import { driverChange, nextWeek, passedOn, repeatDays, repeatLine, type RepeatItem } from './repeatModel';

const item = (o: Partial<RepeatItem> = {}): RepeatItem => ({ id: 'a', ref: 'TRP-1', time: '09:00', loadAt: '2026-12-26T06:00:00Z', route: 'RUH → JED', driverId: 'd1', driverName: 'Ali', plate: '1', hired: false, ...o });

assert.deepEqual(repeatDays('2026-12-30', 4, '2026-12-31'), ['2026-12-30', '2027-01-01', '2027-01-02']);
assert.equal(nextWeek('2026-12-27', '2026-12-26')[0], '2026-12-28');
assert.equal(nextWeek('2026-12-27', '2026-12-29').join().slice(0, 10), '2026-12-30');
assert.equal(nextWeek('2026-12-27', '2026-12-26').length, 7);

// Yesterday 09:00 (06:00Z) repeated today: passed at 08:13Z; a trip after midnight stays after midnight.
const now = Date.parse('2026-12-27T08:13:00Z');
assert.equal(passedOn([item()], '2026-12-26', '2026-12-27', 0, now).length, 1);
assert.equal(passedOn([item({ loadAt: '2026-12-26T22:00:00Z' })], '2026-12-26', '2026-12-27', 0, now).length, 0);
assert.equal(passedOn([item()], '2026-12-26', '2026-12-28', 0, now).length, 0);

const d = (o: any) => ({ id: 'd2', first_name: 'Bader', last_name: 'K', assignedVehicleId: null, ...o });
assert.equal(driverChange(item(), d({ id: 'd1' })), null);
assert.deepEqual(driverChange(item(), d({ assignedVehicleId: 'v2', assignedVehicle: { id: 'v2', plate_number: '7352' } })), { driverId: 'd2', name: 'Bader K', vehicleId: 'v2', plate: '7352' });
assert.equal(driverChange(item(), d({}))!.vehicleId, null);

assert.equal(repeatLine([
  { day: '1', trip_id: 'a', status: 'created', new_trip_id: 'x', new_ref: null },
  { day: '2', trip_id: 'a', status: 'created', new_trip_id: 'y', new_ref: null },
  { day: '2', trip_id: 'b', status: 'skipped', reason: 'Passed' },
  { day: '2', trip_id: 'c', status: 'clash', clashes: [] },
]), '2 created on 2 days, 1 skipped (Passed), 1 needs a decision');
console.log('repeatModel ok');
