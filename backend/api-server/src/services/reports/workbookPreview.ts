/**
 * Reads back a workbook the server is about to send and returns each sheet as text — the
 * preview the operator app shows before a report is downloaded or shared. Because it reads the
 * built file itself, the preview is exactly what the Excel will contain.
 */
import ExcelJS from 'exceljs';

export interface SheetPreview {
  name: string;
  columns: { label: string; type: string }[];
  rows: string[][];
  total_rows: number;
}

const MAX_ROWS = 200;

function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    return `${String(v.getUTCDate()).padStart(2, '0')}/${String(v.getUTCMonth() + 1).padStart(2, '0')}/${v.getUTCFullYear()}`;
  }
  if (typeof v === 'number') {
    const fmt = String(cell.numFmt ?? '');
    if (fmt.includes('%')) return `${(v * 100).toFixed(fmt.includes('.0') ? 1 : 0)}%`;
    if (fmt.includes('.00')) return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  if (typeof v === 'object' && 'result' in v) return v.result == null ? '' : String(v.result);
  return cell.text ?? String(v);
}

/** Every sheet: row 1 is the header (the report workbooks freeze and filter it), the rest the data. */
export async function workbookPreview(buffer: Buffer | Uint8Array): Promise<SheetPreview[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(buffer) as any);
  return wb.worksheets.map((ws) => {
    const width = ws.columnCount;
    const header = ws.getRow(1);
    const columns = Array.from({ length: width }, (_, i) => {
      const below = ws.getRow(2).getCell(i + 1).value;
      const type = typeof below === 'number' ? 'number' : below instanceof Date ? 'date' : 'string';
      return { label: header.getCell(i + 1).text || '', type };
    });
    const rows: string[][] = [];
    const last = ws.actualRowCount;
    for (let r = 2; r <= ws.rowCount && rows.length < MAX_ROWS; r++) {
      const row = ws.getRow(r);
      if (!row.hasValues) continue;
      rows.push(columns.map((_, i) => cellText(row.getCell(i + 1))));
    }
    return { name: ws.name, columns, rows, total_rows: Math.max(0, last - 1) };
  });
}
