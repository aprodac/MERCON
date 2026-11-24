/// <reference types="multer" />
/**
 * Needs a database (DATABASE_URL). One shared trip-sheet format (no customer) must fill for any
 * one customer's day, and for every customer's day at once — the operator app's daily sheet.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import { prisma } from '../db';
import { generateReportTemplate, generateStandardExport, previewReportTemplate, previewStandardExport, summarizeCustomerExports } from '../controllers/reportTemplateController';
import { workbookPreview } from '../services/reports/workbookPreview';

const tag = `sts${Date.now()}`;
const day = '2026-03-10';
const customers: string[] = [];
const trips: string[] = [];
let templateId = '';

function call(handler: (req: any, res: any) => Promise<unknown>, params: Record<string, string>, body: object) {
  return new Promise<{ status: number; json?: any; buffer?: Buffer }>((resolve) => {
    let status = 200;
    const res: any = {
      setHeader() { return res; },
      status(s: number) { status = s; return res; },
      json(j: any) { resolve({ status, json: j }); return res; },
      send(b: Buffer) { resolve({ status, buffer: b }); return res; },
    };
    handler({ params, body, query: {} }, res);
  });
}

/** The customer column of the filled sheet (the template's JDL tab, or the standard Export tab). */
async function cellsOf(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as any);
  const ws = wb.getWorksheet('JDL ') ?? wb.worksheets[0];
  const out: string[] = [];
  ws.eachRow((r) => out.push((r.values as any[]).slice(1).map((v) => String(v ?? '')).join('|')));
  return out;
}

describe('shared trip sheet', () => {
  before(async () => {
    for (const n of ['A', 'B']) customers.push((await prisma.customer.create({ data: { name: `${tag} Cust ${n}`, contact_phone: '0500000000' } as any })).id);
    for (const c of customers) {
      trips.push((await prisma.trip.create({ data: { customerId: c, status: 'Completed', planned_start: new Date(`${day}T08:00:00+03:00`) } as any })).id);
    }
    // A real customer workbook (the JDL sheet), as in the splice tests.
    const file = fs.readFileSync(path.resolve(__dirname, '../../../../docs/templates/COMPANY QUOTATION (1).xlsx'));
    templateId = (await prisma.reportTemplate.create({
      data: {
        name: `${tag} shared`, source: 'trips', customerId: null, original_filename: 'x.xlsx', file_data: file, file_size: file.length,
        layout: { sheetName: 'JDL ', headerRowIdx: 2, dataStartRow: 4, dataEndRow: 53, bandSize: 1, columns: [
          { colIndex: 1, headerText: 'NO.', source: { kind: 'field', key: 'serial' } },
          { colIndex: 2, headerText: 'ORIGIN', source: { kind: 'field', key: 'customer_name' } },
        ] },
      },
    })).id;
  });

  after(async () => {
    await prisma.reportTemplate.deleteMany({ where: { id: templateId } });
    await prisma.trip.deleteMany({ where: { id: { in: trips } } });
    await prisma.customer.deleteMany({ where: { id: { in: customers } } });
    await prisma.$disconnect();
  });

  const mine = (rows: string[]) => rows.filter((r) => r.includes(tag)).map((r) => r.split('|').find((c) => c.includes(tag)));

  it('fills for one customer', async () => {
    const r = await call(generateReportTemplate, { id: templateId }, { startDate: day, endDate: day, customerId: customers[0] });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(mine(await cellsOf(r.buffer!)), [`${tag} Cust A`]);
  });

  it('fills for every customer when none is picked', async () => {
    const r = await call(generateReportTemplate, { id: templateId }, { startDate: day, endDate: day });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(mine(await cellsOf(r.buffer!)).sort(), [`${tag} Cust A`, `${tag} Cust B`]);
  });

  it('standard trips export and summary work without a customer', async () => {
    const r = await call(generateStandardExport, { source: 'trips' }, { startDate: day, endDate: day });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(mine(await cellsOf(r.buffer!)).length, 2);
    const s = await call(summarizeCustomerExports, {}, { startDate: day, endDate: day });
    assert.ok(s.json.data.trips.rows >= 2);
    assert.equal(s.json.data.statement, undefined);
  });

  it('previews the shared layout: its columns and the rows the file will hold', async () => {
    const r = await call(previewReportTemplate, { id: templateId }, { startDate: day, endDate: day });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const sheet = r.json.data.sheets[0];
    assert.deepEqual(sheet.columns.map((c: any) => c.label), ['NO.', 'ORIGIN']);
    const names = sheet.rows.map((row: string[]) => row[1]).filter((n: string) => n.includes(tag)).sort();
    assert.deepEqual(names, [`${tag} Cust A`, `${tag} Cust B`]);
    const one = await call(previewReportTemplate, { id: templateId }, { startDate: day, endDate: day, customerId: customers[1] });
    assert.deepEqual(one.json.data.sheets[0].rows.map((row: string[]) => row[1]).filter((n: string) => n.includes(tag)), [`${tag} Cust B`]);
  });

  it('previews the standard sheet as the same rows the download has', async () => {
    const pv = await call(previewStandardExport, { source: 'trips' }, { startDate: day, endDate: day });
    assert.equal(pv.status, 200, JSON.stringify(pv.json));
    const file = await call(generateStandardExport, { source: 'trips' }, { startDate: day, endDate: day });
    const read = await workbookPreview(file.buffer!);
    assert.equal(pv.json.data.sheets[0].rows.filter((row: string[]) => row.some((c) => c.includes(tag))).length, 2);
    assert.equal(read[0].name, 'Export');
  });

  it('standard sheet: only the picked columns, in that order, under the orange header', async () => {
    const columns = ['customer_name', 'ref_id', 'total_amount'];
    const pv = await call(previewStandardExport, { source: 'trips' }, { startDate: day, endDate: day, columns });
    assert.deepEqual(pv.json.data.sheets[0].columns.map((c: any) => c.label), ['Customer / sender', 'Trip / Job No.', 'Total amount']);
    const file = await call(generateStandardExport, { source: 'trips' }, { startDate: day, endDate: day, columns });
    assert.equal(file.status, 200, JSON.stringify(file.json));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.buffer as any);
    const ws = wb.worksheets[0];
    const head = ws.getRow(4);
    assert.deepEqual([1, 2, 3].map((i) => head.getCell(i).value), ['Customer / sender', 'Trip / Job No.', 'Total amount']);
    assert.equal(head.getCell(4).value, null);
    assert.equal((head.getCell(1).fill as any).fgColor.argb, 'FFE8450F');
    assert.equal(ws.getRow(ws.rowCount).getCell(1).value, 'Total');
    // Driver payout stays out even when asked for; nothing valid picked is refused.
    const internal = await call(generateStandardExport, { source: 'trips' }, { startDate: day, endDate: day, columns: ['driver_payout'] });
    assert.equal(internal.status, 400);
  });

  it('a statement still needs a customer', async () => {
    const r = await call(generateStandardExport, { source: 'statement' }, { startDate: day, endDate: day });
    assert.equal(r.status, 400);
  });
});
