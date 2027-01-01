import ExcelJS from 'exceljs';
import { toast } from 'sonner';
import { formatInDeploymentTz } from '@/lib/datetime';
import { cur } from '@/lib/currency';
import { companyTablePdf, exportLetterhead, saveBlob, type CompanyTable, type CompanyTableKind } from '@/lib/companyPdf';
import { companyShort } from '@/lib/company';

/** Default deployment timezone used by the exporters below when the caller
 *  doesn't have (or doesn't bother passing) the configured value from
 *  `useDeploymentTimezone()` — this is a plain utility file, not a component,
 *  so it has no hook access of its own. */
const DEFAULT_EXPORT_TZ = 'Asia/Riyadh';

const EXCLUDE_KEYS = new Set([
  'id', 'deletedAt', 'created_by', 'updated_by', 'deleted_by',
  'version', 'password_hash', 'userId', 'driverId', 'vehicleId',
  'customerId', 'tripId', 'isActive'
]);

// ─── MERCON brand palette (kept in sync with the app's Tailwind theme) ──────
const BRAND = {
  primary: 'FFE8450F',   // MERCON orange — table headers, PDF headers
  primaryDark: 'FFB93A0C',
  ink: 'FF1E293B',        // slate-800 — titles
  subtle: 'FF64748B',     // slate-500 — subtitles/meta
  border: 'FFE2E8F0',     // slate-200
  zebra: 'FFF8FAFC',      // slate-50
  totalsBg: 'FFF1F5F9',   // slate-100
  totalsBorder: 'FF475569', // slate-600
  good: 'FFDCFCE7',       // green-100
  goodText: 'FF166534',   // green-800
  bad: 'FFFEE2E2',        // red-100
  badText: 'FF991B1B',    // red-800
} as const;

function formatHeaderLabel(key: string): string {
  const map: Record<string, string> = {
    ref_id: 'Job / Ref ID',
    first_name: 'First Name',
    last_name: 'Last Name',
    phone_primary: 'Primary Phone',
    contact_phone: 'Contact Phone',
    plate_number: 'Plate Number',
    capacity_kg: 'Capacity (KG)',
    asset_type: 'Vehicle Type',
    total_amount: `Total Amount (${cur()})`,
    subtotal: `Subtotal (${cur()})`,
    billing_amount: `Billing Rate (${cur()})`,
    total_charges: `Extra Charges (${cur()})`,
    trip_charges: `Driver Charge (${cur()})`,
    balance_amount: `Balance (${cur()})`,
    carrier_name: 'Carrier / Provider',
    createdAt: 'Created Date',
    updatedAt: 'Updated Date',
    actual_start: 'Start Date',
    actual_end: 'End Date',
    planned_start: 'Planned Start',
    planned_end: 'Planned End',
    due_date: 'Due Date',
    issue_date: 'Issue Date',
    expiry_date: 'Expiry Date',
    status: 'Status',
    cost: `Maintenance Cost (${cur()})`,
    service_date: 'Service Date',
    odometer_reading: 'Odometer Reading (KM)',
    workshop_name: 'Workshop Name',
  };

  if (map[key]) return map[key];
  return key
    .replace(/_/g, ' ')
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (str) => str.toUpperCase())
    .trim();
}

function extractValue(val: any, tz: string = DEFAULT_EXPORT_TZ): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'number') return String(val);

  if (typeof val === 'object') {
    if (Array.isArray(val)) {
      return val.map((item) => extractValue(item, tz)).filter(Boolean).join('; ');
    }
    // Unwrap nested relational objects nicely
    if (val.name) return String(val.name);
    if (val.first_name || val.last_name) {
      return `${val.first_name || ''} ${val.last_name || ''}`.trim();
    }
    if (val.plate_number) return String(val.plate_number);
    if (val.ref_id) return String(val.ref_id);
    if (val.username) return String(val.username);
    if (val.title) return String(val.title);
    return '';
  }

  // Format ISO Dates in the deployment's configured display timezone
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(val)) {
    try {
      const d = new Date(val);
      if (!isNaN(d.getTime())) {
        return formatInDeploymentTz(d, tz, 'yyyy-MM-dd');
      }
    } catch (e) {
      // fallback
    }
  }

  return String(val);
}

export function downloadCSV<T extends Record<string, any>>(data: T[], filename: string = 'mercon_export.csv', timezone: string = DEFAULT_EXPORT_TZ) {
  if (!data || !data.length) {
    return;
  }

  // Filter raw keys to exclude internal system fields unless specifically mapped
  const rawKeys = Object.keys(data[0]).filter(k => !EXCLUDE_KEYS.has(k));
  const headers = rawKeys.map(formatHeaderLabel);

  const csvRows: string[] = [];

  // Add header row
  csvRows.push(headers.join(','));

  // Add data rows
  for (const row of data) {
    const values = rawKeys.map(key => {
      let val = extractValue(row[key], timezone);
      val = val.replace(/"/g, '""'); // Escape double quotes for CSV
      if (/[",\n]/.test(val)) {
        val = `"${val}"`;
      }
      return val;
    });
    csvRows.push(values.join(','));
  }

  const csvString = csvRows.join('\n');
  const blob = new Blob(['﻿' + csvString], { type: 'text/csv;charset=utf-8;' }); // UTF-8 BOM for Excel compatibility

  const link = document.createElement('a');
  if (link.download !== undefined) {
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}

/**
 * CSV export with an explicit header/row set — the table-shaped sibling of
 * `downloadCSV`, for callers that already curated their own columns (e.g. to
 * avoid dumping every raw field of a wide entity into the file) rather than
 * deriving them from an object's own keys.
 */
export function downloadCSVTable(headers: string[], rows: any[][], filename: string = 'mercon_export.csv') {
  const csvRows: string[] = [headers.join(',')];
  for (const row of rows) {
    const values = row.map(cell => {
      let val = cell === null || cell === undefined ? '' : String(cell);
      val = val.replace(/"/g, '""');
      if (/[",\n]/.test(val)) val = `"${val}"`;
      return val;
    });
    csvRows.push(values.join(','));
  }
  const csvString = csvRows.join('\n');
  const blob = new Blob(['﻿' + csvString], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ─── Cell classification (shared by the real .xlsx and .pdf engines) ───────
type CellKind = 'text' | 'number' | 'currency' | 'date' | 'status-good' | 'status-bad' | 'center';

const MONEY_WORDS = ['charge', 'amount', 'billing', 'revenue', 'cost', 'total', 'balance', 'credit', 'debit', 'limit', 'payout', 'vat', 'paid', 'profit', 'price', 'spend'];
/** "Total trips", "Credit days", "Margin %" are counts and shares, not money. */
const COUNT_WORDS = /\b(trips?|days?|invoices?|bills?|count|qty|lines?|records?|km|kg|hours?|jobs?|stops?|no\.?|number)\b|%/;
const isMoneyHeader = (headerLower: string) => MONEY_WORDS.some((w) => headerLower.includes(w)) && !COUNT_WORDS.test(headerLower);
/** Some pages hand amounts over as text ("1,234.50", "(20.00)"): in a money column they are numbers again. */
function moneyValue(cell: any): any {
  if (typeof cell !== 'string' || !/^\(?-?\d{1,3}(,\d{3})*\.\d{2}\)?$|^\(?-?\d+\.\d{2}\)?$/.test(cell.trim())) return cell;
  const n = Number(cell.replace(/[(),]/g, ''));
  return cell.trim().startsWith('(') ? -Math.abs(n) : n;
}
/** The company is named by the letterhead, not in every title. */
const plainTitle = (title: string) => { const own = `${companyShort()} `; const t = (title.toLowerCase().startsWith(own.toLowerCase()) ? title.slice(own.length) : title).trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
const GOOD_WORDS = ['active', 'completed', 'delivered', 'paid', 'clear', 'approved', 'available'];
const BAD_WORDS = ['inactive', 'cancelled', 'overdue', 'expired', 'rejected', 'blocked', 'suspended'];

function classifyCell(cell: any, headerLower: string): CellKind {
  if (typeof cell === 'number') {
    return isMoneyHeader(headerLower) ? 'currency' : 'number';
  }
  if (typeof cell === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(cell) || /^\d{2}-\d{2}-\d{4}$/.test(cell) || /^\d{2}\/\d{2}\/\d{4}$/.test(cell)) {
      return 'date';
    }
    if (headerLower.includes('status')) {
      const lower = cell.toLowerCase();
      if (GOOD_WORDS.some(w => lower.includes(w))) return 'status-good';
      if (BAD_WORDS.some(w => lower.includes(w))) return 'status-bad';
      return 'center';
    }
  }
  return 'text';
}

function isTotalsRow(row: any[]): boolean {
  const first = String(row[0] ?? '').trim().toUpperCase();
  return first === 'TOTALS' || first === 'TOTAL' || first === 'GRAND TOTAL';
}

interface TableExportOptions {
  /** Extra descriptive line under the title (defaults to a generated-on stamp). */
  subtitle?: string;
  /** Sheet tab name (Excel only, 31-char limit enforced automatically). */
  sheetName?: string;
  /** Force landscape/portrait for the PDF; auto-detected from column count if omitted. */
  orientation?: 'portrait' | 'landscape';
  /** Visual theme for Excel exports */
  theme?: 'standard' | 'jd-monthly';
}

/**
 * Builds a real, styled .xlsx workbook (brand header row, zebra striping,
 * per-column number/currency/date formats, a bold totals row, frozen header,
 * autofilter, and auto-sized columns) and downloads it.
 */
export async function exportExcelTable(
  title: string,
  headers: string[],
  rows: any[][],
  filename: string = 'mercon_export.xlsx',
  options: TableExportOptions = {}
) {
  const isJdMonthly = options.theme === 'jd-monthly';
  // JD's monthly sheet is their own layout: no letterhead on it
  const letterhead = isJdMonthly ? null : await exportLetterhead();
  title = isJdMonthly ? title : plainTitle(title);
  rows = rows.map((row) => row.map((c, i) => (isMoneyHeader((headers[i] || '').toLowerCase()) ? moneyValue(c) : c)));
  /** Rows above the title for the logo. */
  const top = letterhead ? 1 : 0;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = letterhead?.name || 'Logistics Platform';
  workbook.created = new Date();

  const sheetName = (options.sheetName || title).replace(/[\\*?:/[\]]/g, '').slice(0, 31) || 'Report';
  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: isJdMonthly ? 2 : 4 + top }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1 },
  });

  const colCount = headers.length;

  // ── Title & subtitle band ────────────────────────────────────────────
  sheet.mergeCells(1 + top, 1, 1 + top, colCount);
  const titleCell = sheet.getCell(1 + top, 1);
  titleCell.value = title;
  
  if (isJdMonthly) {
    titleCell.font = { name: 'Calibri', size: 18, bold: true, color: { argb: 'FF000000' } };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF5C9AD6' } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
    titleCell.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
    sheet.getRow(1).height = 32;
  } else {
    titleCell.font = { name: 'Calibri', size: 16, bold: true, color: { argb: BRAND.ink } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
    sheet.getRow(1 + top).height = 26;
  }

  sheet.mergeCells(2 + top, 1, 2 + top, colCount);
  const subtitleCell = sheet.getCell(2 + top, 1);
  subtitleCell.value = options.subtitle
    || `Generated on ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString()} · ${rows.length} record${rows.length === 1 ? '' : 's'}`;
  subtitleCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: BRAND.subtle } };
  if (!isJdMonthly) subtitleCell.alignment = { horizontal: 'center' };
  sheet.getRow(2 + top).height = isJdMonthly ? 0 : 16; // Hide subtitle in JD Monthly

  sheet.getRow(3 + top).height = isJdMonthly ? 0 : 6; // Hide spacer in JD Monthly

  // ── Header row ────────────────────────────────────────────────────────
  const headerRowIdx = isJdMonthly ? 2 : 4 + top; // Move headers up in JD Monthly
  const headerRow = sheet.getRow(headerRowIdx);
  headers.forEach((h, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = h;
    if (isJdMonthly) {
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF000000' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC000' } };
      cell.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
    } else {
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.primary } };
      cell.border = {
        top: { style: 'thin', color: { argb: BRAND.primaryDark } },
        bottom: { style: 'thin', color: { argb: BRAND.primaryDark } },
        left: { style: 'thin', color: { argb: BRAND.primaryDark } },
        right: { style: 'thin', color: { argb: BRAND.primaryDark } },
      };
    }
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  headerRow.height = isJdMonthly ? 28 : 22;

  // ── Data rows ─────────────────────────────────────────────────────────
  rows.forEach((row, rIdx) => {
    const totals = isTotalsRow(row);
    const excelRow = sheet.getRow(headerRowIdx + 1 + rIdx);
    row.forEach((value, cIdx) => {
      const headerLower = (headers[cIdx] || '').toLowerCase();
      const kind = classifyCell(value, headerLower);
      const cell = excelRow.getCell(cIdx + 1);
      cell.value = value === null || value === undefined || value === '' ? null : value;

      switch (kind) {
        case 'currency':
          cell.numFmt = `#,##0.00 "${cur()}"`;
          cell.alignment = { horizontal: isJdMonthly ? 'center' : 'right', vertical: 'middle' };
          break;
        case 'number':
          cell.numFmt = '#,##0';
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
          break;
        case 'date':
          cell.alignment = { horizontal: isJdMonthly ? 'center' : 'left', vertical: 'middle' };
          break;
        case 'status-good':
          if (!isJdMonthly) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.good } };
            cell.font = { bold: true, color: { argb: BRAND.goodText } };
          }
          cell.alignment = { horizontal: isJdMonthly ? 'center' : 'left', vertical: 'middle' };
          break;
        case 'status-bad':
          if (!isJdMonthly) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.bad } };
            cell.font = { bold: true, color: { argb: BRAND.badText } };
          }
          cell.alignment = { horizontal: isJdMonthly ? 'center' : 'left', vertical: 'middle' };
          break;
        case 'center':
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
          break;
        default:
          cell.alignment = { horizontal: isJdMonthly ? 'center' : 'left', vertical: 'middle', wrapText: true };
      }

      if (isJdMonthly) {
        cell.border = {
          top: { style: 'thin', color: { argb: 'FF000000' } },
          bottom: { style: 'thin', color: { argb: 'FF000000' } },
          left: { style: 'thin', color: { argb: 'FF000000' } },
          right: { style: 'thin', color: { argb: 'FF000000' } },
        };
        if (headerLower.includes('charge')) {
          cell.font = { ...(cell.font || {}), color: { argb: 'FFFF0000' } }; // Red text
        }
      } else {
        cell.border = {
          top: { style: 'thin', color: { argb: BRAND.border } },
          bottom: { style: 'thin', color: { argb: BRAND.border } },
          left: { style: 'thin', color: { argb: BRAND.border } },
          right: { style: 'thin', color: { argb: BRAND.border } },
        };
      }

      if (totals) {
        cell.font = { ...(cell.font || {}), bold: true, color: { argb: 'FF0F172A' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.totalsBg } };
        cell.border = {
          ...cell.border,
          top: { style: 'medium', color: { argb: BRAND.totalsBorder } },
          bottom: { style: 'double', color: { argb: BRAND.totalsBorder } },
        };
      } else if (rIdx % 2 === 0) {
        cell.fill = cell.fill || { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.zebra } };
      }
    });
    excelRow.height = 18;
  });

  // ── Column widths (auto-fit from header + sampled content) ─────────────
  headers.forEach((h, i) => {
    let maxLen = h.length;
    for (const row of rows.slice(0, 200)) {
      const v = row[i];
      const len = v === null || v === undefined ? 0 : String(v).length;
      if (len > maxLen) maxLen = len;
    }
    sheet.getColumn(i + 1).width = Math.min(38, Math.max(10, maxLen + 3));
  });

  // ── Letterhead ───────────────────────────────────────────────────────
  if (letterhead) {
    const px = headers.map((_, i) => Math.round((sheet.getColumn(i + 1).width ?? 10) * 7 + 5));
    const sheetPx = px.reduce((a, b) => a + b, 0);
    sheet.mergeCells(1, 1, 1, colCount);
    if (letterhead.header) {
      const width = Math.max(260, Math.min(620, sheetPx));
      const height = (width * letterhead.header.height) / letterhead.header.width;
      // Centred over the table: the column its left edge falls in, and how far into it
      let left = Math.max(0, (sheetPx - width) / 2);
      let col = 0;
      while (col < px.length - 1 && left >= px[col]) left -= px[col++];
      const id = workbook.addImage({ base64: letterhead.header.base64, extension: 'png' });
      sheet.addImage(id, { tl: { col: col + left / px[col], row: 0.08 }, ext: { width, height }, editAs: 'oneCell' });
      sheet.getRow(1).height = height * 0.75 + 8;
    } else {
      const c = sheet.getCell(1, 1);
      c.value = [letterhead.name, letterhead.cr_number && `C.R ${letterhead.cr_number}`, letterhead.vat_number && `VAT ${letterhead.vat_number}`].filter(Boolean).join('  |  ');
      c.font = { name: 'Calibri', size: 13, bold: true, color: { argb: BRAND.ink } };
      c.alignment = { vertical: 'middle', horizontal: 'center' };
      sheet.getRow(1).height = 26;
    }
  }

  // ── Autofilter across the header row ────────────────────────────────
  sheet.autoFilter = {
    from: { row: headerRowIdx, column: 1 },
    to: { row: headerRowIdx, column: colCount },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Excel export for a plain array of record objects (mirrors downloadCSV's
 * header derivation) — a one-line drop-in wherever a CSV export already
 * exists but a styled, real .xlsx is wanted instead.
 */
export async function exportExcel<T extends Record<string, any>>(
  data: T[],
  filename: string = 'mercon_export.xlsx',
  title: string = 'Export',
  options: TableExportOptions = {},
  timezone: string = DEFAULT_EXPORT_TZ
) {
  if (!data || !data.length) return;
  const rawKeys = Object.keys(data[0]).filter(k => !EXCLUDE_KEYS.has(k));
  const headers = rawKeys.map(formatHeaderLabel);
  const rows = data.map(row => rawKeys.map(key => {
    const v = extractValue(row[key], timezone);
    const num = Number(v);
    return v !== '' && !Number.isNaN(num) && typeof row[key] === 'number' ? num : v;
  }));
  await exportExcelTable(title, headers, rows, filename, options);
}

/** Headers and rows as the table the API prints on the company's letterhead. */
export function tableFromRows(title: string, headers: string[], rows: any[][], options: TableExportOptions = {}): CompanyTable {
  const kinds = headers.map((h, i): CompanyTableKind => {
    const lower = h.toLowerCase();
    const cells = rows.map((r) => (isMoneyHeader(lower) ? moneyValue(r[i]) : r[i])).filter((c) => c !== null && c !== undefined && c !== '');
    if (cells.some((c) => typeof c === 'number')) return isMoneyHeader(lower) ? 'money' : 'number';
    return cells.length > 0 && cells.every((c) => classifyCell(c, lower) === 'date') ? 'date' : 'text';
  });
  return {
    title: plainTitle(title),
    subtitle: options.subtitle || `${rows.length} record${rows.length === 1 ? '' : 's'}`,
    ...(options.orientation ? { orientation: options.orientation } : {}),
    columns: headers.map((h, i) => ({
      // The figures carry no currency, so the heading does
      label: kinds[i] === 'money' && !h.includes(cur()) ? `${h} (${cur()})` : h,
      kind: kinds[i],
      ...(h.toLowerCase().includes('status') ? { align: 'center' as const } : {}),
    })),
    rows: rows.map((row) => ({
      cells: headers.map((_, i) => {
        const v = kinds[i] === 'money' ? moneyValue(row[i]) : row[i];
        if (v === null || v === undefined || v === '') return null;
        if (typeof v === 'number') return Number.isFinite(v) ? v : null;
        return typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v);
      }),
      ...(isTotalsRow(row) ? { style: 'total' as const } : {}),
    })),
  };
}

/**
 * A list as a PDF on the company's letterhead, made by the API and downloaded: no print dialog.
 * Says so itself when it fails, as many callers do not wait for it; true once it is saved.
 */
export async function exportPDFTable(
  title: string,
  headers: string[],
  rows: any[][],
  filename: string = 'export.pdf',
  options: TableExportOptions = {}
): Promise<boolean> {
  try {
    saveBlob(await companyTablePdf(tableFromRows(title, headers, rows, options)), filename);
    return true;
  } catch (err: any) {
    toast.error(err?.message || 'The PDF could not be made. Please try again.');
    return false;
  }
}

/**
 * PDF export for a plain array of record objects (mirrors downloadCSV's
 * header derivation), on the company's letterhead.
 */
export async function exportPDF<T extends Record<string, any>>(
  data: T[],
  title: string = 'Export',
  filename?: string,
  options: TableExportOptions = {},
  timezone: string = DEFAULT_EXPORT_TZ
) {
  if (!data || !data.length) return;
  const rawKeys = Object.keys(data[0]).filter(k => !EXCLUDE_KEYS.has(k));
  const headers = rawKeys.map(formatHeaderLabel);
  const rows = data.map(row => rawKeys.map(key => extractValue(row[key], timezone)));
  const safeName = filename
    || `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}_${new Date().toISOString().slice(0, 10)}.pdf`;
  await exportPDFTable(title, headers, rows, safeName, options);
}

export const exportToCSV = downloadCSV;

/** Parses one CSV line respecting double-quoted fields (with "" escaping),
 *  since values can legitimately contain commas (e.g. "Acme, Inc."). */
function parseCSVLine(line: string): string[] {
  const values: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (inQuotes) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      values.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  values.push(current);
  return values;
}

/** Reads an uploaded CSV file into an array of plain objects keyed by a
 *  normalized version of the header row (lowercase, spaces → underscores),
 *  so "Customer Name" and "customer_name" both resolve to `customer_name`. */
export function parseCSVFile(file: File): Promise<Record<string, string>[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.onload = () => {
      try {
        const text = String(reader.result || '').replace(/^﻿/, '');
        const lines = text.split(/\r\n|\n|\r/).filter(line => line.trim().length > 0);
        if (!lines.length) {
          resolve([]);
          return;
        }

        const headers = parseCSVLine(lines[0]).map(h =>
          h.trim().toLowerCase().replace(/\s+/g, '_')
        );

        const rows: Record<string, string>[] = [];
        for (let i = 1; i < lines.length; i++) {
          const values = parseCSVLine(lines[i]);
          const row: Record<string, string> = {};
          headers.forEach((h, idx) => {
            row[h] = (values[idx] ?? '').trim();
          });
          rows.push(row);
        }
        resolve(rows);
      } catch (e) {
        reject(e as Error);
      }
    };
    reader.readAsText(file);
  });
}
