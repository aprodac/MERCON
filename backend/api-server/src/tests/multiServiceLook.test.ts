/**
 * The Multi-service states (shared-types multiServiceLook) the web and the phone both draw:
 * one word and one cue per state, so the same thing reads the same on both.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crewLook, iqamaLook, memberLook, partnerBillLook, supplierLook, timesheetDayLook, workLook, workSheetLook } from '@mercon/shared-types';

test('Iqama: expired red, due amber with days left, valid green, no date grey', () => {
  assert.deepEqual(iqamaLook({ iqama_status: 'expired', iqama_expiry: '2026-11-28T00:00:00.000Z' }), { cue: 'bad', label: 'Iqama expired 28 Nov 2026', short: 'Iqama expired' });
  assert.equal(iqamaLook({ iqama_status: 'due', iqama_days: 11 }).label, 'Iqama 11 days left');
  assert.equal(iqamaLook({ iqama_status: 'due', iqama_days: 1 }).label, 'Iqama 1 day left');
  assert.equal(iqamaLook({ iqama_status: 'due', iqama_days: 0 }).label, 'Iqama expires today');
  assert.equal(iqamaLook({ iqama_status: 'due', iqama_days: 3 }).cue, 'warn');
  assert.equal(iqamaLook({ iqama_status: 'valid', iqama_expiry: '2027-09-27' }).label, 'Iqama to 27 Sept 2027');
  assert.equal(iqamaLook({ iqama_status: 'valid', iqama_expiry: '2027-09-27' }).cue, 'good');
  assert.equal(iqamaLook({ iqama_status: 'none' }).cue, 'quiet');
});

test('supplier: our own grey, a partner violet by name', () => {
  assert.deepEqual(supplierLook(null), { cue: 'quiet', label: 'Our own', short: 'Own' });
  assert.deepEqual(supplierLook('Al Noor Manpower'), { cue: 'partner', label: 'Al Noor Manpower', short: 'Partner' });
});

test('crew member: unavailable, then Iqama expired, then double-booked, then supplier', () => {
  const base = { iqama_status: 'valid' as const, clashes: [] as { order_ref: string | null }[], provider: null };
  assert.equal(memberLook(base).cue, 'quiet');
  assert.equal(memberLook({ ...base, provider: { name: 'Al Noor' } }).cue, 'partner');
  assert.deepEqual(memberLook({ ...base, clashes: [{ order_ref: 'ORD-0021' }] }), { cue: 'warn', label: 'Also on ORD-0021', short: 'Double-booked' });
  assert.equal(memberLook({ ...base, iqama_status: 'expired', clashes: [{ order_ref: 'ORD-0021' }] }).cue, 'bad');
  assert.equal(memberLook({ ...base, iqama_status: 'expired', unavailable: true }).cue, 'quiet');
});

test('crew size: complete green, short amber', () => {
  assert.deepEqual(crewLook(2, 2), { cue: 'good', label: '2 of 2 named', short: '2/2' });
  assert.deepEqual(crewLook(1, 3), { cue: 'warn', label: '1 of 3 named', short: '1/3' });
  assert.equal(crewLook(0, 3).label, '3 to name');
});

test('timesheet day: signed green, filled amber, empty grey', () => {
  assert.equal(timesheetDayLook({ signoff: {}, rows: [{}], total_hours: 9 }).cue, 'good');
  assert.equal(timesheetDayLook({ signoff: null, rows: [{}], total_hours: 9 }).label, 'To sign');
  assert.equal(timesheetDayLook({ signoff: null, rows: [], total_hours: 0 }).cue, 'quiet');
  assert.equal(timesheetDayLook(null).label, 'Not filled');
});

test("work's timesheets: days to sign first, then what is signed, none = null", () => {
  assert.equal(workSheetLook(null, 'Hour'), null);
  assert.equal(workSheetLook({ days_signed: 0, days_open: 0, units: null, hours: null }, 'Hour'), null);
  assert.deepEqual(workSheetLook({ days_signed: 2, days_open: 1, units: 27.25, hours: 27.25 }, 'Hour'), { cue: 'warn', label: '1 day to sign', short: 'To sign' });
  assert.equal(workSheetLook({ days_signed: 2, days_open: 0, units: 27.25, hours: 27.25 }, 'Hour')!.label, '27.25 h signed');
  assert.equal(workSheetLook({ days_signed: 2, days_open: 0, units: 2, hours: 18 }, 'Day')!.label, '2 days signed');
});

test('work and partner bill states', () => {
  assert.equal(workLook('InProgress').label, 'On site');
  assert.equal(workLook('Planned', true).label, 'Not started');
  assert.equal(workLook('Done').cue, 'good');
  assert.equal(partnerBillLook('PartiallyPaid').label, 'Part paid');
  assert.equal(partnerBillLook('Paid').cue, 'good');
  assert.equal(partnerBillLook('Draft').cue, 'quiet');
});
