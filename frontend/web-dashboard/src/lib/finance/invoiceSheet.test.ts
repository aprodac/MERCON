import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type { SheetMatch, SheetTrip } from '@/services/financeService';
import { headerField, linesOf, noAnswers, planSheet, readInvoiceSheet, readTab, savedFormatOf, sheetDate, sheetNumber, sheetResult, typedDescription, type SheetLine } from './invoiceSheet';

const fileOf = async (fill: (ws: ExcelJS.Worksheet) => void, name = 'sheet.xlsx') => {
  const wb = new ExcelJS.Workbook();
  fill(wb.addWorksheet('Dec'));
  const buf = await wb.xlsx.writeBuffer();
  return { name, arrayBuffer: async () => buf } as unknown as File;
};
const f = (h: string) => headerField(h)?.field ?? null;

describe('column titles', () => {
  it('reads MERCON’s own sheet', () => {
    expect(['Row number', 'Trip / Job No.', 'AWB / shipment no.', 'Trip date', 'Driver name', 'Driver mobile', 'Vehicle plate', 'Vehicle type', 'Pickup location', 'Dropoff location', 'Extra charges (waiting, stops, etc.)', 'Billing amount', 'Total amount', 'Trip status', 'Line type'].map(f))
      .toEqual([null, 'ref', 'awb', 'date', null, null, 'plate', 'vehicle', 'from', 'to', 'charges', 'amount', 'total', null, null]);
  });
  it('reads the tax invoice’s columns and two-language titles', () => {
    expect(['Date', 'Description', 'AWB\nNUMBER', 'Rate', 'QTY', 'VAT 15%', 'VAT', '出发地 start', '目的地 destination'].map(f)).toEqual(['date', 'description', 'awb', 'amount', 'qty', null, null, 'from', 'to']);
  });
  it('never takes a VAT or VAT-inclusive column as the price', () => {
    expect(['Total incl. VAT', 'Total Inc Tax', 'Amount excluding VAT', 'Total before VAT'].map(f)).toEqual([null, null, 'amount', 'total']);
  });
});

describe('cells', () => {
  it('dates are day first; Excel serials work', () => {
    expect([sheetDate('05/12/2026'), sheetDate('5-Dec-26'), sheetDate('2026-12-05'), sheetDate(46361), sheetDate('12/25/2026'), sheetDate('n/a')]).toEqual(['2026-12-05', '2026-12-05', '2026-12-05', '2026-12-05', '2026-12-25', null]);
  });
  it('money with currency and commas', () => {
    expect([sheetNumber('SAR 1,800.50'), sheetNumber(12), sheetNumber('-'), sheetNumber('')]).toEqual([1800.5, 12, null, null]);
  });
});

describe('reading a file', () => {
  it('skips the merged title and the totals row, keeps Excel’s row numbers', async () => {
    const file = await fileOf((ws) => {
      ws.mergeCells('A1:D1');
      ws.getCell('A1').value = 'Trip date and total amount — December';
      ws.getRow(4).values = ['Trip No', 'Date', 'Route', 'Amount'];
      ws.getRow(5).values = ['TRP-1', new Date(Date.UTC(2026, 11, 1)), 'RUH-JED', 1800];
      ws.getRow(7).values = ['TRP-2', '02/12/2026', 'RUH-DMM', { formula: '900*2', result: 1800 }];
      ws.getRow(8).values = ['Total', null, null, 3600];
    });
    const [tab] = await readInvoiceSheet(file);
    const { lines, skipped } = linesOf(tab, tab.columns);
    expect(lines.map((l) => [l.row, l.ref, l.date, l.amount])).toEqual([[5, 'TRP-1', '2026-12-01', 1800], [7, 'TRP-2', '2026-12-02', 1800]]);
    expect(skipped).toBe(1);
  });
  it('says what to do with an old file type', async () => {
    await expect(readInvoiceSheet({ name: 'a.xls' } as File)).rejects.toThrow(/save it as \.xlsx/);
  });
  it('a total column is split over the quantity', () => {
    const tab = readTab('a', [['Description', 'QTY', 'Total'], ['Waiting', 4, 300]])!;
    expect(linesOf(tab, tab.columns).lines[0]).toMatchObject({ qty: 4, amount: 75, amount_is_total: true });
  });
});

const trip = (id: string, o: Partial<SheetTrip> = {}): SheetTrip => ({ id, ref_id: `TRP-${id}`, awb: null, date: '2026-12-01', plates: [], route: '', status: 'Completed', customerId: 'c', billing: 1000, charges: 0, invoiced_on: null, draft_on: null, ...o });
const line = (row: number, o: Partial<SheetLine> = {}): SheetLine => ({ row, ref: null, awb: null, date: '2026-12-01', plate: null, description: '10 TON RUH TO JED', qty: 1, amount: 1000, amount_is_total: false, charges: null, ...o });
const m = (row: number, status: SheetMatch['status'], t: SheetTrip | null, o: Partial<SheetMatch> = {}): SheetMatch => ({ row, status, trip: t, sheet_price: 1000, options: [], ...o });

describe('planning', () => {
  it('a different price waits for an answer; the sheet’s price is then put on the trip', () => {
    const lines = [line(5, { amount: 950 })];
    const matches = [m(5, 'price', trip('1', { charges: 50 }), { sheet_price: 950 })];
    expect(planSheet(lines, matches, noAnswers())[0]).toMatchObject({ kind: 'ask', adds: null });
    const sheet = planSheet(lines, matches, { ...noAnswers(), prices: { 5: 'sheet' } });
    expect(sheet[0]).toMatchObject({ kind: 'trip', adds: 1000 });
    expect(sheetResult(sheet)).toEqual({ trips: [{ id: '1', ref: 'TRP-1', rate: 950 }], typed: [], prices: [{ tripId: '1', amount: 950 }] });
    const kept = sheetResult(planSheet(lines, matches, { ...noAnswers(), prices: { 5: 'trip' } }));
    expect(kept.prices).toEqual([]);
    expect(kept.trips[0].rate).toBe(1000);
  });
  it('a trip with no price takes the sheet’s without asking', () => {
    expect(planSheet([line(5)], [m(5, 'price', trip('1', { billing: 0 }))], noAnswers())[0]).toMatchObject({ kind: 'trip', adds: 1000, priceAsk: false });
  });
  it('a row with no trip becomes a typed line that keeps its date and AWB', () => {
    const p = planSheet([line(5, { awb: 'SRA1', qty: 2 })], [m(5, 'not_found', null)], noAnswers());
    expect(p[0]).toMatchObject({ kind: 'typed', adds: 2000 });
    expect(sheetResult(p).typed).toEqual([{ description: '10 TON RUH TO JED · 01-12-2026 · AWB SRA1', quantity: 2, rate: 1000 }]);
    expect(typedDescription(line(1, { description: '', date: null }))).toBe('Transport');
  });
  it('invoiced and repeated trips are never added, and one trip can’t be chosen twice', () => {
    const t = trip('1');
    expect(planSheet([line(5)], [m(5, 'invoiced', trip('1', { invoiced_on: 'INV-9' }))], noAnswers())[0]).toMatchObject({ kind: 'blocked', included: false, reason: 'Already on INV-9' });
    const p = planSheet([line(5), line(6)], [m(5, 'ready', t), m(6, 'choose', null, { options: [t, trip('2')] })], { ...noAnswers(), trips: { 6: '1' } });
    expect(p[1]).toMatchObject({ kind: 'blocked', reason: 'Same trip as row 5' });
  });
  it('unticked rows add nothing', () => {
    expect(sheetResult(planSheet([line(5)], [m(5, 'ready', trip('1'))], { ...noAnswers(), off: new Set([5]) }))).toEqual({ trips: [], typed: [], prices: [] });
  });
});

describe('a sheet made with a customer’s saved format', () => {
  const titles = ['月份month', '日期 Date', '单号 Shipment No', 'Destination', 'Vehicle number', 'Amount'];
  const field = (key: string) => ({ kind: 'field' as const, key: key as any });
  const format = (customerId: string | null, headers = titles) => ({
    name: 'Extra trips', customerId, source: 'trips',
    layout: {
      sheetName: 'extra', headerRowIdx: 1, dataStartRow: 2, dataEndRow: 3, bandSize: 1,
      columns: ['month', 'date', 'awb_number', 'destination_local', 'vehicle_plate', 'total_amount'].map((k, i) => ({ colIndex: i + 1, headerText: headers[i], source: field(k) })),
    },
  });
  const row = ['DECEMBER', '2026-12-04', null, 'Riyadh Local (round trip)', 'SRA-6706', 650];
  const tab = (headers = titles, cells = row) => readTab('extra', [headers, cells])!;

  it('knows the customer, and that Amount already holds the extra charges', () => {
    const hit = savedFormatOf(tab(), [format('c1')], '')!;
    expect(hit.customerId).toBe('c1');
    expect(linesOf(tab(), hit.columns).lines[0]).toMatchObject({ date: '2026-12-04', plate: 'SRA-6706', amount: 650, amount_is_total: true });
  });
  it('still reads it when they added a column', () => {
    const wider = tab(['Checked', ...titles], ['yes', ...row] as any);
    expect(linesOf(wider, savedFormatOf(wider, [format('c1')], '')!.columns).lines[0]).toMatchObject({ plate: 'SRA-6706', amount: 650 });
  });
  it('does not guess a customer two share the layout with, nor use another customer’s', () => {
    expect(savedFormatOf(tab(), [format('c1'), format('c2')], '')!.customerId).toBeNull();
    expect(savedFormatOf(tab(), [format('c1')], 'c2')).toBeNull();
    expect(savedFormatOf(tab(['Date', 'Trip', 'Amount', 'To', 'AWB', 'Truck']), [format('c1')], '')).toBeNull();
  });
});
