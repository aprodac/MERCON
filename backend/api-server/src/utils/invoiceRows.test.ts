/** The two invoices the owner sent (31 Dec) rebuilt from trips: iMile 134 (per trip) and JDL 200 (monthly). */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { invoiceTotals } from './invoiceMath';
import { planRows, printedRows, rowLabel, split, type InvoiceStyle, type RowItem, type RowOptions, type RowTrip, type StoredRowLine } from './invoiceRows';

type Q = NonNullable<RowTrip['quotation']>;
const st = (name: string, type = 'Dropoff', code: string | null = null) => ({ type, code, name });
const quote = (id: string, size: string, from: string, to: string[], rate: number, extra: Partial<Q> = {}): Q => ({
  id, rate, basis: 'PER_MONTH', operation: 'MONTHLY', category: 'ROUND_TRIP', size, trucks: null, tripsPerTruck: null,
  stops: [st(from, 'Pickup'), ...to.map((t) => st(t))], ...extra,
});
let n = 0;
const trips = (q: Q | null, plate: string | null, count: number, rate: number, month = '2026-03', over: Partial<RowTrip> = {}): RowItem[] =>
  Array.from({ length: count }, (_, i) => ({
    rate, discount_pct: 0, tax_rate: 15,
    trip: { id: `t${++n}`, ref: `TRP-${n}`, awb: null, day: `${month}-${String((i % 30) + 1).padStart(2, '0')}`, plate, size: q?.size ?? '10 TON', operation: 'Monthly', category: q?.category ?? 'ROUND_TRIP', stops: [], quotation: q, ...over },
  }));
const invoice = (items: RowItem[], style: InvoiceStyle, options?: RowOptions, billed?: Map<string, { amount: number; trips: number }>) => {
  const plan = planRows(items, style, options, billed);
  const byId = new Map(items.map((i) => [i.trip.id, i.trip]));
  const lines: StoredRowLine[] = plan.lines.map((p) => ({ ...p, description: p.row_label, quantity: 1, trip: byId.get(p.tripId)! }));
  return { ...plan, ...printedRows(lines, style), totals: invoiceTotals(plan.lines), stored: lines };
};
const brief = (r: { description: string; rate: number; quantity: number; taxAmount: number; amount: number }) => [r.description, r.rate, r.quantity, r.taxAmount, Math.round((r.amount + r.taxAmount) * 100) / 100];

describe('iMile: price per trip × trips', () => {
  const local = quote('q5', '10 TON', 'Riyadh', ['Riyadh'], 17850, { category: '10_HRS' });
  const items = [
    ...trips(quote('q1', '10 TON', 'Khamis', ['Abha'], 13500), 'A', 30, 450),
    ...trips(quote('q2', '10 TON', 'Khamiz', ['Muhayil'], 14970), 'B', 30, 499),
    ...trips(quote('q3', '10 TON', 'Madinah', ['Madinah'], 12600, { category: '10_HRS' }), 'C', 30, 420),
    ...trips(quote('q4', '10 TON', 'Riyadh', ['Al Baha'], 52500), 'D', 30, 1750),
    ...trips(local, 'E', 30, 595), ...trips(local, 'F', 30, 595),
  ];
  const inv = invoice(items, 'TRIPS');
  test('the rows of invoice 134', () => {
    assert.deepEqual(inv.rows.map(brief), [
      ['10 TON KHAMIS TO ABHA (MONTHLY)', 450, 30, 2025, 15525],
      ['10 TON KHAMIZ TO MUHAYIL (MONTHLY)', 499, 30, 2245.5, 17215.5],
      ['10 TON MADINAH TO MADINAH LOCAL 10HRS (MONTHLY)', 420, 30, 1890, 14490],
      ['10 TON RIYADH TO AL BAHA (MONTHLY)', 1750, 30, 7875, 60375],
      ['10 TON RIYADH TO RIYADH LOCAL 10HRS (MONTHLY-1)', 595, 30, 2677.5, 20527.5],
      ['10 TON RIYADH TO RIYADH LOCAL 10HRS (MONTHLY-2)', 595, 30, 2677.5, 20527.5],
    ]);
  });
  test('its totals: 129,270 + 19,390.50 = 148,660.50', () => assert.deepEqual([inv.totals.subtotal, inv.totals.tax_amount, inv.totals.total], [129270, 19390.5, 148660.5]));
  test('no limit: 31 trips bill 31', () => assert.deepEqual(invoice(trips(quote('q9', '10 TON', 'Riyadh', ['Abha'], 13500), 'A', 31, 450), 'TRIPS').rows.map((r) => r.quantity), [31]));
  test('a whole month of monthly trips reads as the month; part of one, first to last trip', () => {
    assert.deepEqual(inv.period, { from: '2026-03-01', to: '2026-03-31' });
    assert.deepEqual(invoice(trips(quote('q9', '10 TON', 'Riyadh', ['Abha'], 13500), 'A', 12, 450), 'TRIPS').period, { from: '2026-03-01', to: '2026-03-12' });
  });
});

describe('JDL: the full monthly price per truck', () => {
  const m = '2026-10';
  const duty = quote('d', '10 TON', 'RUH', ['RUH'], 11610, { basis: 'PER_TRIP', category: '10_HRS' });
  const items = [
    ...trips(quote('a', '3 TON', 'HAIL', ['QUR'], 14250, { tripsPerTruck: 15 }), 'DRA-6455', 15, 950, m),
    ...trips(quote('a', '3 TON', 'HAIL', ['QUR'], 14250, { tripsPerTruck: 15 }), 'DRA-6485', 13, 950, m),
    ...trips(quote('b', '5 TON', 'JED', ['MAK', 'TAIF', 'JED'], 15000), 'ESA-4244', 26, 500, m),
    ...trips(quote('k', '3 TON', 'KHA', ['MUH', 'QUN'], 16500), 'DRA-6456', 25, 550, m),
    ...trips(quote('j', '5 TON', 'KHA', ['NAJ'], 15900), 'DRA-6487', 27, 530, m),
    ...trips(quote('w', '3 TON', 'RUH', ['DWD'], 15500), 'DRA-6484', 26, 516.67, m),
    ...trips(quote('h', '10 TON', 'RUH', ['HOF'], 21950, { basis: 'PER_TRIP' }), 'ESA-4207', 26, 731.67, m),
    ...trips(quote('c', '10 TON', 'RUH', ['MED', 'YNB'], 26055, { tripsPerTruck: 15 }), 'VSA-3071', 15, 1737, m),
    ...trips(quote('c', '10 TON', 'RUH', ['MED', 'YNB'], 26055, { tripsPerTruck: 15 }), 'BRA-4012', 14, 1737, m),
    ...trips(duty, 'SRA-6706', 30, 387, m), ...trips(duty, 'SRA-6708', 29, 387, m), ...trips(duty, 'NDA-5085', 24, 387, m), ...trips(duty, 'XXX-1', 4, 387, m),
  ];
  const inv = invoice(items, 'MONTHLY');
  test('every row of invoice 200, in its order; a replacement plate adds no truck', () => {
    assert.deepEqual(inv.rows.map((r) => [r.description, r.awb, ...brief(r).slice(1)]), [
      ['03 TON HAIL TO QUR (MONTHLY)', 'DRA-6455', 28500, 1, 4275, 32775],
      ['05 TON JED TO MAK & TAIF (MONTHLY)', 'ESA-4244', 15000, 1, 2250, 17250],
      ['03 TON KHA TO MUH & QUN (MONTHLY)', 'DRA-6456', 16500, 1, 2475, 18975],
      ['05 TON KHA TO NAJ (MONTHLY)', 'DRA-6487', 15900, 1, 2385, 18285],
      ['03 TON RUH TO DWD (MONTHLY)', 'DRA-6484', 15500, 1, 2325, 17825],
      ['10 TON RUH TO HOF (MONTHLY)', 'ESA-4207', 21950, 1, 3292.5, 25242.5],
      ['10 TON RUH TO MED & YNB (MONTHLY)', 'VSA-3071', 52110, 1, 7816.5, 59926.5],
      ['10 TON RUH TO RUH LOCAL 10HRS (MONTHLY) 1', 'SRA-6706', 11610, 1, 1741.5, 13351.5],
      ['10 TON RUH TO RUH LOCAL 10HRS (MONTHLY) 2', 'SRA-6708', 11610, 1, 1741.5, 13351.5],
      ['10 TON RUH TO RUH LOCAL 10HRS (MONTHLY) 3', 'NDA-5085', 11610, 1, 1741.5, 13351.5],
    ]);
    assert.deepEqual([...new Set(inv.rows.map((r) => r.day))], ['2026-10-01']);
    assert.deepEqual(inv.period, { from: '2026-10-01', to: '2026-10-31' });
  });
  test('its totals: 200,290 + 30,043.50 = 230,333.50', () => assert.deepEqual([inv.totals.subtotal, inv.totals.tax_amount, inv.totals.total], [200290, 30043.5, 230333.5]));
  test('three trucks taking turns: a full lane and a half one', () => {
    const q = quote('c', '10 TON', 'RUH', ['MED'], 26055, { tripsPerTruck: 15 });
    assert.deepEqual(invoice([...trips(q, 'A', 15, 1737, m), ...trips(q, 'B', 15, 1737, m), ...trips(q, 'C', 15, 1737, m)], 'MONTHLY').rows.map((r) => r.rate), [52110, 26055]);
  });
  test('trucks and price can be typed', () => {
    const r = invoice(items.slice(28, 54), 'MONTHLY', { 'b|2026-10': { trucks: 2, price: 14000 } });
    assert.deepEqual(r.rows.map((x) => [x.rate, x.quantity]), [[14000, 1], [14000, 1]]);
  });
  test('a month partly on another invoice bills only the rest, never twice', () => {
    const half = items.slice(0, 10);
    assert.equal(invoice(half, 'MONTHLY', {}, new Map([['a|2026-10', { amount: 10450, trips: 18 }]])).totals.subtotal, 18050);
    assert.equal(invoice(half, 'MONTHLY', {}, new Map([['a|2026-10', { amount: 28500, trips: 18 }]])).totals.subtotal, 0);
  });
  test('extra trips stay price × trips', () => {
    const extra = trips(quote('e', '5 TON', 'RUH', ['HBT'], 1327, { basis: 'PER_TRIP', operation: 'EXTRA' }), 'P', 3, 1327, m, { operation: 'Extra' });
    assert.deepEqual(invoice(extra, 'MONTHLY').rows.map((r) => [r.description, r.rate, r.quantity]), [['05 TON RUH TO HBT (ROUND TRIP)', 1327, 3]]);
  });
  test('two VAT rates in one month still charge the month once', () => {
    const mixed = items.slice(0, 28).map((i, k) => ({ ...i, tax_rate: k < 5 ? 0 : 15 }));
    assert.equal(invoice(mixed, 'MONTHLY').totals.subtotal, 28500);
  });
});

test('trips with no quotation linked join the row of the same wording and price', () => {
  const linked = trips(quote('q', '10 TON', 'Jeddah', ['Makkah'], 17995), 'A', 5, 599.83);
  const loose = trips(null, 'A', 2, 599.83, '2026-03', { stops: [st('Jeddah', 'Pickup'), st('Makkah')] });
  assert.deepEqual(invoice([...loose, ...linked], 'TRIPS').rows.map((r) => [r.description, r.quantity]), [['10 TON JEDDAH TO MAKKAH (MONTHLY)', 7]]);
});

describe('wording', () => {
  const base = trips(null, null, 1, 430)[0].trip;
  const driver = [st('Riyadh load 1', 'Pickup', 'RUH'), st('riyadh', 'Pickup', 'RUH'), st('Riyadh offload 1', 'Dropoff', 'RUH'), st('الرياض load 2', 'Pickup', 'الرياض LOAD 2'), st('riyadh', 'Dropoff', 'RUH-2')];
  test('never the driver’s loads and offloads', () => {
    assert.equal(rowLabel({ ...base, category: '10_HRS', stops: driver }), '10 TON RUH TO RUH LOCAL 10HRS (MONTHLY)');
    assert.equal(rowLabel({ ...base, category: '12_HRS', stops: [st('الرياض load 1', 'Pickup'), st('Riyadh offload 1')] }, 'name'), '10 TON RIYADH TO RIYADH LOCAL 12HRS (MONTHLY)');
  });
  test('the quotation wins over the trip’s own stops', () => assert.equal(rowLabel({ ...base, stops: driver, quotation: quote('x', '5 TON', 'Jeddah', ['Yanbu', 'Madinah'], 41400) }, 'name'), '5 TON JEDDAH TO YANBU & MADINAH (MONTHLY)'));
  test('no billing type is not called monthly; no route gives nothing', () => {
    assert.equal(rowLabel({ ...base, operation: null, category: null, stops: [st('A', 'Pickup'), st('B')] }), '10 TON A TO B');
    assert.equal(rowLabel({ ...base, stops: [st('A', 'Pickup')] }), null);
  });
});

describe('older invoices and ZATCA', () => {
  const items = trips(quote('q2', '10 TON', 'Khamis', ['Muhayil'], 14970), 'B', 11, 499, '2026-12');
  const old: StoredRowLine[] = items.map((i) => ({ tripId: i.trip.id, description: 'RIYADH LOAD 1 TO …', quantity: 1, rate: 499, discount_pct: 0, amount: 499, tax_rate: 15, tax_amount: 74.85, row_no: null, row_label: null, row_qty: null, trip: i.trip }));
  test('an invoice saved before this prints grouped, at the same amounts', () => {
    const r = printedRows(old, null).rows;
    assert.deepEqual(r.map(brief), [['10 TON KHAMIS TO MUHAYIL (MONTHLY)', 499, 11, 823.35, 6312.35]]);
  });
  test('one ZATCA already has stays as it was sent', () => assert.equal(printedRows(old, null, true).rows.length, 11));
  test('trips with AWB numbers keep a row each', () => assert.equal(printedRows(old.map((l, i) => ({ ...l, trip: { ...l.trip!, awb: `AWB${i}` } })), null).rows.length, 11));
  test('extra charges and typed lines keep their own rows, after the trips', () => {
    const typed: StoredRowLine = { ...old[0], tripId: null, trip: null, description: 'Fuel', rate: 100, amount: 100, tax_amount: 15 };
    const charge: StoredRowLine = { ...old[0], tripChargeId: 'c', description: 'Waiting — TRP-1', rate: 50, quantity: 3, amount: 150, tax_amount: 22.5 };
    assert.deepEqual(printedRows([typed, charge, ...old], null).rows.map((r) => [r.quantity, r.rate]), [[11, 499], [3, 50], [1, 100]]);
  });
  test('every row is quantity × price = net, as ZATCA checks', () => {
    for (const style of ['TRIPS', 'MONTHLY', 'EACH'] as const) {
      const list = [...trips(quote('z', '10 TON', 'Riyadh', ['Jeddah'], 11600), 'A', 29, 386.67), ...trips(quote('y', '10 TON', 'Riyadh', ['Abha'], 9999), 'A', 7, 333.3)].map((i, k) => ({ ...i, discount_pct: k % 2 ? 7.5 : 0 }));
      const inv = invoice(list, style);
      inv.rows.forEach((r) => { assert.equal(Math.round(r.quantity * r.rate * 100) / 100, r.amount); assert.equal(Math.round((r.amount * 15 + Number.EPSILON) * 1) / 100 - r.taxAmount < 0.011, true); });
      assert.equal(Math.round(inv.rows.reduce((s, r) => s + r.amount, 0) * 100) / 100, inv.totals.subtotal);
      assert.equal(Math.round(inv.rows.reduce((s, r) => s + r.taxAmount, 0) * 100) / 100, inv.totals.tax_amount);
    }
  });
  test('shares always add up', () => assert.equal(Math.round(split(14500, 17).reduce((a, b) => a + b, 0) * 100) / 100, 14500));
});
