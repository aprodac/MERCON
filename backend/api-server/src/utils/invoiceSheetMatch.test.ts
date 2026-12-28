import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { matchSheet, samePlate, sheetCustomer, type SheetTrip } from './invoiceSheetMatch';

const trip = (id: string, o: Partial<SheetTrip> = {}): SheetTrip => ({
  id, ref_id: `TRP-${id}`, awb: null, date: '2026-12-01', plates: ['3071 ABC'], route: 'RUH → JED', status: 'Completed', customerId: 'c1',
  billing: 1000, charges: 0, invoiced_on: null, draft_on: null, ...o,
});
const one = (row: any, trips: SheetTrip[]) => matchSheet([{ row: 5, ...row }], trips, 'c1')[0];

describe('matching a confirmed sheet to trips', () => {
  test('by trip number, however it is typed', () => {
    assert.equal(one({ ref: ' trp 0012', amount: 1000 }, [trip('0012'), trip('0013')]).trip?.id, '0012');
  });
  test('by AWB, also when the sheet calls it the job number', () => {
    const t = [trip('1', { awb: 'SRA670' }), trip('2', { awb: 'SRA671' })];
    assert.equal(one({ awb: 'sra-671' }, t).trip?.id, '2');
    assert.equal(one({ ref: 'SRA670' }, t).trip?.id, '1');
  });
  test('an unknown trip number is not guessed from the day and truck', () => {
    assert.equal(one({ ref: 'TRP-9999', date: '2026-12-01', plate: '3071 ABC' }, [trip('1')]).status, 'not_found');
  });
  test('by day and truck; the price settles two trips on one day', () => {
    const t = [trip('1'), trip('2', { billing: 700 })];
    assert.equal(one({ date: '2026-12-01', plate: '3071', amount: 700 }, t).trip?.id, '2');
    const both = one({ date: '2026-12-01', plate: '3071' }, t);
    assert.equal(both.status, 'choose');
    assert.equal(both.options.length, 2);
  });
  test('the day before is offered, never picked', () => {
    const m = one({ date: '2026-12-02', plate: '3071 ABC' }, [trip('1')]);
    assert.equal(m.status, 'choose');
    assert.equal(m.trip, null);
  });
  test('a different price is flagged; a total has the extra charges taken off first', () => {
    assert.deepEqual([one({ ref: 'TRP-1', amount: 950 }, [trip('1')])].map((m) => [m.status, m.sheet_price]), [['price', 950]]);
    assert.equal(one({ ref: 'TRP-1', amount: 1100, amount_is_total: true }, [trip('1', { charges: 100 })]).status, 'ready');
    assert.equal(one({ ref: 'TRP-1', amount: 800 }, [trip('1', { billing: 0 })]).status, 'price');
    assert.equal(one({ ref: 'TRP-1' }, [trip('1', { billing: 0 })]).status, 'no_price');
  });
  test('trips that cannot be billed say why', () => {
    const s = (o: Partial<SheetTrip>) => one({ ref: 'TRP-1', amount: 1000 }, [trip('1', o)]).status;
    assert.equal(s({ status: 'Invoiced', invoiced_on: 'INV-1' }), 'invoiced');
    assert.equal(s({ draft_on: 'INV-2' }), 'on_draft');
    assert.equal(s({ status: 'InTransit' }), 'not_completed');
    assert.equal(s({ customerId: 'c2' }), 'other_customer');
  });
  test('the same trip twice is billed once', () => {
    const m = matchSheet([{ row: 5, ref: 'TRP-1' }, { row: 9, ref: 'TRP-1' }], [trip('1')], 'c1');
    assert.deepEqual(m.map((x) => [x.status, x.first_row]), [['ready', undefined], ['repeated', 5]]);
  });
  test('a day-and-truck row gets the trip no other row names', () => {
    const m = matchSheet([{ row: 5, date: '2026-12-01', plate: '3071' }, { row: 6, ref: 'TRP-1' }], [trip('1'), trip('2')], 'c1');
    assert.deepEqual(m.map((x) => x.trip?.id), ['2', '1']);
  });
  test('plates', () => {
    assert.ok(samePlate('3071 ABC', '3071-abc'));
    assert.ok(samePlate('3071', '3071 ABC'));
    assert.ok(!samePlate('3071 XYZ', '3071 ABC'));
  });
  test('whose sheet it is', () => {
    const t = [trip('1'), trip('2'), trip('3', { customerId: 'c2' })];
    assert.equal(sheetCustomer([{ row: 1, ref: 'TRP-1' }, { row: 2, ref: 'TRP-2' }, { row: 3, ref: 'TRP-3' }], t), 'c1');
    assert.equal(sheetCustomer([{ row: 1, ref: 'TRP-1' }, { row: 3, ref: 'TRP-3' }], t), null);
  });
});

test('two alike runs of one truck on one day are paired when the sheet has both, asked about when it has one', () => {
  const run = (id: string) => trip(id, { date: '2026-12-15', plates: ['SRA-6706'], billing: 550, charges: 0, awb: null });
  const row = (n: number) => ({ row: n, date: '2026-12-15', plate: 'SRA-6706', amount: 550 });
  const both = matchSheet([row(2), row(3)], [run('a'), run('b')], 'c1');
  assert.deepEqual(both.map((m) => [m.status, m.trip?.id]), [['ready', 'a'], ['ready', 'b']]);
  assert.equal(matchSheet([row(2)], [run('a'), run('b')], 'c1')[0].status, 'choose');
  const priced = matchSheet([row(2), row(3)], [run('a'), { ...run('b'), billing: 600 }], 'c1');
  assert.equal(priced[0].trip?.id, 'a');
});
