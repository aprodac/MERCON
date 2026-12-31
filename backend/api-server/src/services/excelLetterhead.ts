/** The company's header artwork across the top of a sheet, over the table. */
import fs from 'fs';
import path from 'path';
import type ExcelJS from 'exceljs';
import { localImage, type LetterheadCompany } from './letterheadKit';

/** Fills row 1 (left empty for it) with the artwork, or the company's name when it has none. Column widths must be set first. */
export function addExcelLetterhead(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, columns: number, company: LetterheadCompany) {
  const px = Array.from({ length: columns }, (_, i) => Math.round((ws.getColumn(i + 1).width ?? 9) * 7 + 5));
  const sheetPx = px.reduce((a, b) => a + b, 0);
  ws.mergeCells(1, 1, 1, columns);
  const file = localImage(company.headerUrl);
  if (file && path.extname(file).toLowerCase() === '.png') {
    const png = fs.readFileSync(file);
    const width = Math.max(260, Math.min(620, sheetPx));
    const height = (width * png.readUInt32BE(20)) / png.readUInt32BE(16);
    let left = Math.max(0, (sheetPx - width) / 2);
    let col = 0;
    while (col < px.length - 1 && left >= px[col]) left -= px[col++];
    ws.addImage(wb.addImage({ base64: png.toString('base64'), extension: 'png' }), { tl: { col: col + left / px[col], row: 0.08 }, ext: { width, height }, editAs: 'oneCell' });
    ws.getRow(1).height = height * 0.75 + 8;
    return;
  }
  const c = ws.getCell(1, 1);
  c.value = [company.nameEn, company.crNumber && `C.R ${company.crNumber}`, company.vatNumber && `VAT ${company.vatNumber}`].filter(Boolean).join('  |  ');
  c.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF1E293B' } };
  c.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(1).height = 26;
}
