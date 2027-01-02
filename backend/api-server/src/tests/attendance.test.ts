/** The attendance sheet's rules. No database. Run: npm run test:attendance */
import test from 'node:test';
import assert from 'node:assert/strict';
import { dayList, dayOf, daysWorked, leaveWithout, undoChanges } from '@mercon/shared-types';

const leave = (type: 'Annual' | 'Absent', start_date: string, end_date: string, pay_percent: number) => ({ type, start_date, end_date, pay_percent, note: null });
const p = { joining_date: '2027-01-03', leaving_date: null, days_off: [5], leaves: [leave('Absent', '2027-01-05', '2027-01-05', 0), leave('Absent', '2027-01-06', '2027-01-06', 50)], worked_days: ['2027-01-15', '2027-01-29'] };
const today = '2027-01-20';
const days = Array.from({ length: 31 }, (_, i) => `2027-01-${String(i + 1).padStart(2, '0')}`);

test('each day is worked out, never guessed from trips', () => {
  const kind = (d: string) => dayOf(p, d, today).kind;
  assert.equal(kind('2027-01-02'), 'out');
  assert.equal(kind('2027-01-04'), 'work'); // no trip, still at work
  assert.equal(kind('2027-01-05'), 'leave');
  assert.equal(kind('2027-01-08'), 'off'); // a Friday
  assert.equal(kind('2027-01-15'), 'offWorked'); // a Friday with a trip
  assert.equal(kind('2027-01-29'), 'off'); // a trip still to come
  assert.equal(kind(today), 'work');
  assert.equal(kind('2027-01-21'), 'ahead');
});
test('days worked stop at today and count half days as half', () => {
  // 3 to 20 Jan is 18 days: less two Fridays, one worked; one absent; one half
  assert.equal(daysWorked(p, days, today), 15.5);
});
test('taking days out of a leave leaves both ends', () => {
  const l = { start_date: '2027-01-10', end_date: '2027-01-20' };
  assert.deepEqual(leaveWithout(l, '2027-01-13', '2027-01-14'), [{ start_date: '2027-01-10', end_date: '2027-01-12' }, { start_date: '2027-01-15', end_date: '2027-01-20' }]);
  assert.deepEqual(leaveWithout(l, '2027-01-01', '2027-01-31'), []);
  assert.deepEqual(leaveWithout(l, '2027-01-10', '2027-01-10'), [{ start_date: '2027-01-11', end_date: '2027-01-20' }]);
});
test('undo puts back only the days that were marked', () => {
  assert.deepEqual(undoChanges('e', [leave('Annual', '2027-01-10', '2027-01-20', 100)], '2027-01-18', '2027-01-25'), [
    { employee_id: 'e', from: '2027-01-18', to: '2027-01-25', type: null },
    { employee_id: 'e', from: '2027-01-18', to: '2027-01-20', type: 'Annual', pay_percent: 100, note: null },
  ]);
});
test('the payslip lists the days of its month only', () => {
  assert.equal(dayList([{ start_date: '2027-01-12', end_date: '2027-01-12' }, { start_date: '2027-01-05', end_date: '2027-01-07' }, { start_date: '2027-01-30', end_date: '2027-02-03' }], '2027-01'), '5–7, 12, 30–31 Jan');
  assert.equal(dayList([{ start_date: '2027-01-30', end_date: '2027-03-03' }], '2027-02'), '1–28 Feb');
});
