import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { buildOverallRows, chargeColumn, companyShortNames, overallColumns, overallTotals, overallWorkbook, placeCode, type OverallTrip } from '../services/reports/overallTripSheet';

let n = 0;
const at = (s: string) => new Date(`${s}+03:00`);
const stop = (name: string, stop_type = 'Dropoff', leg_index = 0) => ({ stop_type, leg_index, location_name: name, location_address: null, location: null });
const trip = (x: object = {}) => {
  n += 1;
  return {
    id: `t${n}`, ref_id: `TRP-${n}`, set_day: null, planned_start: at('2026-12-24T15:00:00'), actual_start: null, createdAt: at('2026-12-20T10:00:00'),
    operation_type: 'Monthly', customerId: 'c', customer: { name: 'JDL' }, rate_category: 'SINGLE_TRIP', vehicle_type: '10 TON', carrier_name: null, is_third_party: false,
    billing_amount: 599, driver_payout: 55, co_driver_payout: 0, co_driver_id: null,
    driver: { first_name: 'Mohd', last_name: 'Shahzad', phone_primary: '0500000000' }, coDriver: null, vehicle: { plate_number: 'ESA-4244', capacity_kg: 10000 },
    subcontract: null, quotation: null, charges: [], stops: [stop('Jeddah', 'Pickup'), stop('Makkah'), stop("At Ta'if")],
    ...x,
  } as unknown as OverallTrip;
};
const day = (trips: OverallTrip[], d = '2026-12-24', to = d) => buildOverallRows(trips, { startDate: d, endDate: to, tz: 'Asia/Riyadh' });

describe('overall trip sheet', () => {
  it('reads like the office sheet', () => {
    const [r] = day([trip()]);
    assert.deepEqual([r.sender, r.receiver, r.carrier, r.vehicle_type, r.driver], ['JDL JED', 'JDL MAK TAIF (MONTHLY)', 'MERCON LOGISTICS', '10 TON', 'MOHD SHAHZAD']);
    assert.deepEqual([r.billing, r.total, r.trip_charges, r.balance], [599, 599, 55, 544]);
    const local = day([trip({ customer: { name: 'Imile Delivery Saudi Logistics' }, rate_category: '10_HRS', stops: [stop('Riyadh', 'Pickup'), stop('Riyadh')] })])[0];
    assert.deepEqual([local.sender, local.receiver], ['IMILE RUH', 'IMILE RUH LOCAL (MONTHLY) 10 HRS']);
    const round = day([trip({ operation_type: 'Extra', rate_category: 'ROUND_TRIP', stops: [stop('Riyadh', 'Pickup'), stop('Jeddah'), stop('Jeddah', 'Pickup', 1), stop('Riyadh', 'Dropoff', 1)] })])[0];
    assert.equal(round.receiver, 'JDL JED (ROUND TRIP)');
  });

  it('a truck of the set that loads after midnight stays with its set; an extra trip keeps its own day', () => {
    const late = trip({ planned_start: at('2026-12-25T02:00:00') });
    const extra = trip({ planned_start: at('2026-12-25T02:00:00'), operation_type: 'Extra' });
    const moved = trip({ planned_start: at('2026-12-24T15:00:00'), set_day: new Date('2026-12-25T00:00:00Z') });
    const byQuotation = trip({ planned_start: at('2026-12-25T03:00:00'), operation_type: null, quotation: { operation_type: 'MONTHLY', line_type: null } });
    const all = [trip(), late, extra, moved, byQuotation];
    assert.deepEqual(day(all).map((r) => r.tripRef), [all[0], late, byQuotation].map((t) => t.ref_id));
    assert.ok(day(all).every((r) => r.day === '2026-12-24'));
    assert.deepEqual(day(all, '2026-12-25').map((r) => r.tripRef), [moved.ref_id, extra.ref_id]);
  });

  it('the job number runs through the month and starts again on the 1st', () => {
    const on = (d: string) => trip({ planned_start: at(`${d}T15:00:00`) });
    const all = [on('2026-11-30'), on('2026-12-01'), on('2026-12-01'), on('2026-12-24'), on('2027-01-01')];
    assert.deepEqual(day(all).map((r) => [r.serial, r.job]), [[1, 3]]);
    assert.deepEqual(day(all, '2026-11-30', '2027-01-01').map((r) => r.job), [1, 1, 2, 3, 1]);
  });

  it('company by company, monthly before extra', () => {
    const x = trip({ operation_type: 'Extra', planned_start: at('2026-12-24T08:00:00') });
    const m = trip();
    const i = trip({ customer: { name: 'Imile Delivery' }, planned_start: at('2026-12-24T22:00:00') });
    assert.deepEqual(day([x, m, i]).map((r) => r.tripRef), [i.ref_id, m.ref_id, x.ref_id]);
  });

  it('waiting and stops have their own columns, and extras + billing = total', () => {
    const [r] = day([trip({ charges: [{ charge_type: 'Waiting / Labor', amount: 100 }, { charge_type: 'Additional Stop', amount: 50 }] })]);
    assert.deepEqual([r.waiting, r.stops, r.other, r.total, r.balance], [100, 50, 0, 749, 694]);
    assert.ok(!overallColumns([r]).some((c) => c.key === 'other'));
    const [o] = day([trip({ charges: [{ charge_type: 'Trolley Fee', amount: 30 }] })]);
    assert.deepEqual([o.other, o.total], [30, 629]);
    assert.ok(overallColumns([o]).some((c) => c.key === 'other'), 'never hidden inside another column');
    assert.deepEqual(['Labour Charge', 'Extra stops', 'Detention'].map(chargeColumn), ['waiting', 'stops', 'waiting']);
  });

  it('a third party trip shows who drove it and what they are paid', () => {
    const [r] = day([trip({ is_third_party: true, billing_amount: 1327, driver_payout: 0, driver: null, vehicle: null,
      subcontract: { driverName: 'Amin Khan', driverPhone: '0552', vehiclePlate: 'ESA-2214', vehicleType: '5 TON', cost: 1150, provider: { name: 'Ameen Khan' } } })]);
    assert.deepEqual([r.carrier, r.driver, r.plate, r.vehicle_type, r.trip_charges, r.balance], ['3DP/ AMEEN KHAN', 'AMIN KHAN', 'ESA-2214', '05 TON', 1150, 177]);
  });

  it('names: Arabic cities, saved codes, and companies that share a first word', () => {
    assert.equal(placeCode({ location_name: 'الرياض Load 1', location_address: null, location: null }), 'RUH');
    assert.equal(placeCode({ location_name: 'Some depot', location_address: null, location: { code: 'WAE', name: 'x', city: null } }), 'WAE');
    assert.equal(placeCode({ location_name: 'Sakaka load 2', location_address: null, location: null }), 'SAKAKA');
    assert.deepEqual([...companyShortNames(['Al Nahdi Co', 'Shipa Delivery', 'JDL', 'JDL Express']).values()], ['AL NAHDI', 'SHIPA', 'JDL', 'JDL EXPRESS']);
  });

  it('the Excel has the office columns, live totals, and opens with no trips too', async () => {
    const rows = day([trip(), trip({ billing_amount: 401.5 })]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await overallWorkbook(rows)) as any);
    const ws = wb.worksheets[0];
    assert.deepEqual((ws.getRow(1).values as string[]).slice(1), ['S/L', 'DATE', 'JOB #', 'DRIVER NAME', 'VEHICLE NO:', 'VEHICLE TYPE', 'MOBILE NUMBER', 'MERCON OR 3RD PARTY', 'SENDER/CUSTOMER', 'RECEIVER',
      'WAITING/ LABOR CHARGES', 'ADDITIONAL STOPS', 'BILLING AMOUNT', 'TOTAL AMOUNT', 'TRIP CHARGES', 'BALANCE AMOUNT', 'COMPANY NAME']);
    assert.deepEqual(ws.getCell('N2').value, { formula: 'SUM(K2:M2)', result: 599 });
    assert.deepEqual(ws.getCell('P2').value, { formula: 'N2-O2', result: 544 });
    assert.deepEqual(ws.getCell('N5').value, { formula: 'SUM(N2:N3)', result: overallTotals(rows).total });
    assert.ok((await overallWorkbook([])).length > 0);
  });
});
