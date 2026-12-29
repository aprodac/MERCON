import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import type { TemplateLayout } from '@mercon/shared-types';
import { inspectTemplate } from './inspect';
import { generateFromTemplate } from './splice';
import { evaluateFormula } from './formulaValues';
import { retitleMonth } from './headingMonth';
import { truckSize } from './tripReportData';

/** A customer's sheet as they come: a dated title, a row of instructions, their VAT formulas, a total. */
async function customerSheet() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Confirmation');
  ws.addRow(['VEHICLE RENTAL DETAILS OF MAY 2026']);
  ws.addRow(['VENDOR NAME', 'DATE', 'DESTINATION', 'Rental Method', 'VEHICLE TYPE', 'Vehicle Number', 'REMARK', 'CHARGES', 'VAT', 'INC VAT']);
  ws.addRow(['Company', 'Date', '', 'Monthly/Extra', '5ton/10ton', 'Mention number', '', null, { formula: '+H3*15/100' }, { formula: '+H3+I3' }]);
  for (let r = 4; r <= 6; r++) ws.addRow(['MERCON', new Date(Date.UTC(2026, 4, r)), r === 5 ? 'Jeddah' : 'Riyadh local (10 hrs)', 'EXTRA', r === 5 ? '05 TON' : '10 TON', `AAA-${r}000`, 'FRESH LOAD', 100, { formula: `+H${r}*15/100`, result: 15 }, { formula: `+H${r}+I${r}`, result: 115 }]);
  ws.addRow([]);
  // Their total starts under the instructions row
  ws.addRow(['TOTAL', null, null, null, null, null, null, { formula: 'SUM(H4:H7)', result: 300 }, { formula: 'SUM(I4:I7)', result: 45 }, { formula: 'SUM(J4:J6)', result: 345 }]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

test('learns each column from its title and what the sample rows hold', async () => {
  const sheet = (await inspectTemplate(await customerSheet())).bestSheet!;
  assert.deepEqual([sheet.headerRowIdx, sheet.dataStartRow, sheet.dataEndRow], [2, 3, 6]);
  assert.deepEqual(
    sheet.columns.map((c) => (c.isFormula ? 'formula' : c.suggestedField ?? c.sameText ?? null)),
    ['MERCON', 'date', 'destination_local', 'billing_type', 'vehicle_size', 'vehicle_plate', 'FRESH LOAD', 'total_amount', 'formula', 'formula'],
  );
});

for (const count of [2, 4, 9]) {
  test(`fills it for ${count} trips: title month, VAT and a total of every trip, with results stored`, async () => {
    const file = await customerSheet();
    const s = (await inspectTemplate(file)).bestSheet!;
    const layout: TemplateLayout = {
      sheetName: s.sheetName, headerRowIdx: s.headerRowIdx, dataStartRow: s.dataStartRow, dataEndRow: s.dataEndRow, bandSize: s.bandSize,
      columns: s.columns.map((c) => ({ colIndex: c.colIndex, headerText: c.headerText, source: c.isFormula ? { kind: 'formula' } : c.suggestedField ? { kind: 'field', key: c.suggestedField } : { kind: 'const', value: c.sameText! } })),
    };
    const rows = Array.from({ length: count }, (_, i) => ({ date: new Date(Date.UTC(2026, 11, i + 1)), destination_local: 'Riyadh Local (10 hrs)', billing_type: 'EXTRA', vehicle_size: '10 TON', vehicle_plate: `B-${i}`, total_amount: 200 }));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(generateFromTemplate(file, layout, rows, { months: { from: '2026-12', to: '2026-12' } }) as any);
    const ws = wb.worksheets[0];
    assert.equal(ws.getCell('A1').value, 'VEHICLE RENTAL DETAILS OF DECEMBER 2026');
    assert.deepEqual(ws.getCell('B3').value, new Date(Date.UTC(2026, 11, 1)), 'the date keeps the format of their real rows');
    assert.equal((ws.getCell('I3').value as any).result, 30);
    const total = ws.getRow(ws.rowCount);
    assert.equal(total.getCell(1).value, 'TOTAL');
    assert.deepEqual([8, 9, 10].map((c) => (total.getCell(c).value as any).result), [count * 200, count * 30, count * 230]);
  });
}

test('month in a heading keeps its style, and spans months', () => {
  assert.equal(retitleMonth('Trips May 2026', '2026-06', '2026-06'), 'Trips June 2026');
  assert.equal(retitleMonth('SEP-2026', '2026-12', '2026-12'), 'DEC-2026');
  assert.equal(retitleMonth('JUNE 2026', '2026-11', '2026-12'), 'NOVEMBER - DECEMBER 2026');
  assert.equal(retitleMonth('JUNE 2026', '2026-12', '2027-01'), 'DECEMBER 2026 - JANUARY 2027');
  assert.equal(retitleMonth('Contract 2026, may change', '2026-12', '2026-12'), 'Contract 2026, may change');
});

test('works out simple formulas and leaves the rest to Excel', () => {
  const at = (r: string) => ({ A1: 100, A2: 50 } as Record<string, number>)[r] ?? null;
  assert.equal(evaluateFormula('+A1*15/100', at), 15);
  assert.equal(evaluateFormula('SUM(A1:A3)*(1+15%)', at), 172.5);
  assert.equal(evaluateFormula('$A$1-A2', at), 50);
  assert.equal(evaluateFormula('IF(A1>1,2,3)', at), null);
  assert.equal(evaluateFormula("Sheet2!A1", at), null);
  assert.equal(evaluateFormula('A1/A9', at), null);
});

test('truck size as customers write it', () => {
  assert.deepEqual(['10 TON', '5TON', '6.5M-10TON', '3-4 TON', '40 FEET', 'Box', null].map(truckSize), ['10 TON', '05 TON', '10 TON', '3-4 TON', '40 FEET', null, null]);
});
