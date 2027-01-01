import { suggestField } from '../services/reports/xlsxTemplate/aliases';
import { Request, Response } from 'express';
import { z } from 'zod';
import { logger } from '../utils/logger';
import { prisma } from '../db';
import ExcelJS from 'exceljs';
import { addExcelLetterhead } from '../services/excelLetterhead';
import { loadCompanyLetterhead } from '../services/companyLetterhead';
import {
  LINE_TYPES,
  REPORT_FIELDS_BY_SOURCE,
  REPORT_SOURCE_LABELS,
  REPORT_SOURCES,
  type ReportSource,
  type TemplateLayout,
} from '@mercon/shared-types';
import { inspectTemplate, storedSheetGrid } from '../services/reports/xlsxTemplate/inspect';
import { generateFromTemplate, type ReportRow } from '../services/reports/xlsxTemplate/splice';
import { fetchTripRows, TripReportFilters } from '../services/reports/xlsxTemplate/tripReportData';
import { loadOverallRows, overallColumns, overallTotals, overallWorkbook } from '../services/reports/overallTripSheet';
import { fetchStatementRows } from '../services/reports/xlsxTemplate/statementData';
import { fetchRateRows } from '../services/reports/xlsxTemplate/rateData';
import { isMercon } from '../utils/companyIdentity';

/*
 * A report template is one customer's own Excel layout for data MERCON sends
 * them — trips (the trip sheet that goes with an invoice), their statement of
 * account, or their rates. Managed on Customer → Excel exports; a trips
 * format can also be filled from an invoice (its exact trips).
 */

const fieldKeys = [...new Set(Object.values(REPORT_FIELDS_BY_SOURCE).flatMap((fields) => fields.map((f) => f.key)))] as [string, ...string[]];
const fieldsOf = (source: ReportSource) => new Set<string>(REPORT_FIELDS_BY_SOURCE[source].map((f) => f.key));
const INTERNAL_FIELDS = new Set(['driver_payout', 'balance_amount']);
/** In the standard sheet of an invoice, or when picked. */
const VAT_FIELDS = new Set(['vat_amount', 'total_with_vat']);
const WORDED_FIELDS = new Set(['billing_type', 'month', 'vehicle_size', 'destination_local']);
const sourceSchema = z.enum(REPORT_SOURCES);

/** Every mapped field must belong to the format's data type. */
function checkLayoutFields(layout: TemplateLayout, source: ReportSource): string | null {
  const allowed = fieldsOf(source);
  const bad = layout.columns.find((c) => c.source.kind === 'field' && !allowed.has(c.source.key));
  return bad ? `Column “${bad.headerText}” is mapped to a field that isn’t part of ${REPORT_SOURCE_LABELS[source]}` : null;
}

/**
 * MERCON's own layout, in the web dashboard's export design (exportExcelTable): a title band, a
 * subtitle, the MERCON-orange header row with white bold text, zebra rows with light borders,
 * money as "SAR", a bold totals row, a frozen header and filters (owner, 20 Nov: "the orange
 * header excels in the web dashboard — can't we get that same design?").
 */
const XL = {
  primary: 'FFE8450F', primaryDark: 'FFB93A0C', ink: 'FF1E293B', subtle: 'FF64748B',
  border: 'FFE2E8F0', zebra: 'FFF8FAFC', totalsBg: 'FFF1F5F9', totalsBorder: 'FF475569',
} as const;

async function buildStandardWorkbook(opts: {
  title: string;
  subtitle: string;
  fields: ReadonlyArray<{ key: string; label: string; type: string }>;
  rows: ReportRow[];
  /** Add a totals row under the money columns (not for a running balance). */
  totals?: boolean;
}) {
  const { fields, rows } = opts;
  const { company } = await loadCompanyLetterhead();
  const wb = new ExcelJS.Workbook();
  wb.creator = company.nameEn;
  wb.created = new Date();
  const ws = wb.addWorksheet('Export', {
    views: [{ state: 'frozen', ySplit: 5 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const cols = Math.max(1, fields.length);
  const thin = (argb: string) => ({ style: 'thin' as const, color: { argb } });

  // Row 1 is the letterhead
  ws.mergeCells(2, 1, 2, cols);
  const title = ws.getCell(2, 1);
  title.value = opts.title;
  title.font = { name: 'Calibri', size: 16, bold: true, color: { argb: XL.ink } };
  title.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(2).height = 26;

  ws.mergeCells(3, 1, 3, cols);
  const sub = ws.getCell(3, 1);
  sub.value = [opts.subtitle, `${rows.length} record${rows.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
  sub.font = { name: 'Calibri', size: 10, italic: true, color: { argb: XL.subtle } };
  sub.alignment = { horizontal: 'center' };
  ws.getRow(3).height = 16;
  ws.getRow(4).height = 6;

  const head = ws.getRow(5);
  fields.forEach((f, i) => {
    const c = head.getCell(i + 1);
    c.value = f.label;
    c.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.primary } };
    c.border = { top: thin(XL.primaryDark), bottom: thin(XL.primaryDark), left: thin(XL.primaryDark), right: thin(XL.primaryDark) };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  head.height = 22;

  const valueOf = (row: ReportRow, f: { key: string; type: string }) => {
    const v = (row as Record<string, unknown>)[f.key];
    if (v === null || v === undefined || v === '') return null;
    if (f.type === 'date') return new Date(v as string);
    if (f.type === 'money' || f.type === 'number') return Number(v);
    return String(v);
  };
  const styleCell = (c: ExcelJS.Cell, type: string) => {
    if (type === 'money') { c.numFmt = '#,##0.00 "SAR"'; c.alignment = { horizontal: 'right', vertical: 'middle' }; }
    else if (type === 'number') { c.numFmt = '#,##0'; c.alignment = { horizontal: 'center', vertical: 'middle' }; }
    else if (type === 'date') { c.numFmt = 'dd/mm/yyyy'; c.alignment = { horizontal: 'left', vertical: 'middle' }; }
    else c.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    c.border = { top: thin(XL.border), bottom: thin(XL.border), left: thin(XL.border), right: thin(XL.border) };
  };

  rows.forEach((row, r) => {
    const line = ws.getRow(6 + r);
    fields.forEach((f, i) => {
      const c = line.getCell(i + 1);
      c.value = valueOf(row, f);
      styleCell(c, f.type);
      if (r % 2 === 0) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.zebra } };
    });
    line.height = 18;
  });

  const money = fields.map((f, i) => (f.type === 'money' ? i : -1)).filter((i) => i >= 0);
  if (opts.totals && rows.length && money.length) {
    const line = ws.getRow(6 + rows.length);
    fields.forEach((f, i) => {
      const c = line.getCell(i + 1);
      if (money.includes(i)) c.value = rows.reduce((sum, row) => sum + (Number((row as Record<string, unknown>)[f.key]) || 0), 0);
      else if (i === 0) c.value = 'Total';
      styleCell(c, f.type === 'money' ? 'money' : 'string');
      c.font = { bold: true, color: { argb: 'FF0F172A' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.totalsBg } };
      c.border = { ...c.border, top: { style: 'medium', color: { argb: XL.totalsBorder } }, bottom: { style: 'double', color: { argb: XL.totalsBorder } } };
    });
    line.height = 20;
  }

  fields.forEach((f, i) => {
    let width = f.label.length;
    for (const row of rows.slice(0, 200)) {
      const v = valueOf(row, f);
      const len = v instanceof Date ? 10 : typeof v === 'number' && f.type === 'money' ? String(Math.round(v)).length + 8 : v == null ? 0 : String(v).length;
      width = Math.max(width, len);
    }
    ws.getColumn(i + 1).width = Math.min(40, Math.max(10, width + 3));
  });
  if (fields.length) ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5, column: fields.length } };
  addExcelLetterhead(wb, ws, cols, company);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const layoutSchema = z.object({
  sheetName: z.string().min(1),
  headerRowIdx: z.number().int().min(1),
  dataStartRow: z.number().int().min(1),
  dataEndRow: z.number().int().min(1),
  bandSize: z.number().int().min(1).max(8),
  columns: z.array(
    z.object({
      colIndex: z.number().int().min(1),
      headerText: z.string(),
      source: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('field'), key: z.enum(fieldKeys) }),
        z.object({ kind: z.literal('const'), value: z.string() }),
        z.object({ kind: z.literal('formula') }),
        z.object({ kind: z.literal('blank') }),
      ]),
    })
  ),
  tokens: z.record(z.string(), z.string()).optional(),
});

/** Multipart bodies carry `layout` as a JSON string. */
const jsonLayout = z.preprocess((v) => {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}, layoutSchema);

// The format's line-type filter (stored in the legacy rate_category column); '' / 'all' = every trip.
const optionalLineType = z.preprocess(
  (v) => (v === '' || v === 'all' ? null : v),
  z.enum(LINE_TYPES, { message: 'Unknown line type' }).nullable().optional()
);

const createBody = z.object({
  name: z.string().trim().min(1, 'Give the format a name'),
  customerId: z.string().uuid('Pick the customer this format belongs to'),
  source: sourceSchema.default('trips'),
  rate_category: optionalLineType,
  layout: jsonLayout,
});

const updateBody = z.object({
  name: z.string().trim().min(1).optional(),
  rate_category: optionalLineType,
  layout: jsonLayout.optional(),
});

const runBody = z.union([
  z.object({ invoiceId: z.string().uuid() }),
  z.object({
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    status: z.string().optional(),
    // Only for a shared format (or a standard trips export): whose trips go in the sheet.
    // Left out = every customer's trips in the period — one sheet for the whole company.
    customerId: z.string().uuid().optional(),
  }),
  z.object({}), // rates: no period
]);

const ALL_CUSTOMERS = 'All customers';

const summarySelect = {
  id: true,
  name: true,
  source: true,
  customerId: true,
  customer: { select: { name: true } },
  rate_category: true,
  original_filename: true,
  file_size: true,
  layout: true,
  version: true,
  createdAt: true,
  updatedAt: true,
} as const;

const validationError = (res: Response, err: z.ZodError) =>
  res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: err.issues[0]?.message ?? 'Invalid input' } });

const notFound = (res: Response, what = 'Trip sheet format') =>
  res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: `${what} not found` } });

/* ─── Inspect (no persistence) ────────────────────────────────────────────── */
export const inspectUploadedTemplate = async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'No file uploaded' } });
    }
    const source = sourceSchema.safeParse(req.query.source ?? 'trips');
    if (!source.success) return validationError(res, source.error);
    const inspection = await inspectTemplate(req.file.buffer, source.data);
    res.json({ success: true, data: inspection });
  } catch (error) {
    logger.error({ err: error }, 'Template inspection error:');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to inspect template file' } });
  }
};

/* ─── CRUD ─────────────────────────────────────────────────────────────────── */
/**
 * `?customerId=` lists that customer's formats plus any older shared ones
 * (customerId null, from before formats belonged to a customer).
 */
export const listReportTemplates = async (req: Request, res: Response) => {
  try {
    const customerId = typeof req.query.customerId === 'string' ? req.query.customerId : undefined;
    if (customerId && !z.string().uuid().safeParse(customerId).success) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'customerId must be a UUID' } });
    }
    const templates = await prisma.reportTemplate.findMany({
      where: { deletedAt: null, ...(customerId ? { OR: [{ customerId }, { customerId: null }] } : {}) },
      select: summarySelect,
      orderBy: [{ name: 'asc' }],
    });
    res.json({ success: true, data: templates });
  } catch (error) {
    logger.error({ err: error }, 'List report templates error:');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to list trip sheet formats' } });
  }
};

export const getReportTemplate = async (req: Request, res: Response) => {
  try {
    const template = await prisma.reportTemplate.findFirst({
      where: { id: req.params.id as string, deletedAt: null },
      select: summarySelect,
    });
    if (!template) return notFound(res);
    res.json({ success: true, data: template });
  } catch (error) {
    logger.error({ err: error }, 'Get report template error:');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to get trip sheet format' } });
  }
};

/**
 * GET /report-templates/:id/sample — the top of a saved format's own Excel
 * (title rows, header, sample rows) and each column's sample value, so the
 * phone can show the sheet and the samples while editing a saved format.
 */
export const getReportTemplateSample = async (req: Request, res: Response) => {
  try {
    const template = await prisma.reportTemplate.findFirst({
      where: { id: req.params.id as string, deletedAt: null },
      select: { file_data: true, layout: true },
    });
    if (!template) return notFound(res);
    const layout = template.layout as unknown as TemplateLayout;
    const sample = await storedSheetGrid(Buffer.from(template.file_data), layout);
    res.json({ success: true, data: sample ?? { grid: null, samples: {}, allSheets: [] } });
  } catch (error) {
    logger.error({ err: error }, 'Report template sample error:');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Could not read the format’s file' } });
  }
};

export const createReportTemplate = async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'No file uploaded' } });
    }
    const parsed = createBody.safeParse(req.body);
    if (!parsed.success) return validationError(res, parsed.error);
    const { name, customerId, source, rate_category, layout } = parsed.data;
    const fieldError = checkLayoutFields(layout as TemplateLayout, source);
    if (fieldError) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: fieldError } });

    const customer = await prisma.customer.findFirst({ where: { id: customerId, deletedAt: null }, select: { id: true } });
    if (!customer) return notFound(res, 'Customer');

    const userId = (req as any).user?.id;
    const template = await prisma.reportTemplate.create({
      data: {
        name,
        customerId,
        source,
        // Line-type filter: trips and rates only — a statement has no line type.
        rate_category: source === 'statement' ? null : rate_category ?? null,
        original_filename: req.file.originalname,
        file_data: req.file.buffer,
        file_size: req.file.size,
        layout: layout as any,
        created_by: userId,
        updated_by: userId,
      },
      select: summarySelect,
    });
    res.status(201).json({ success: true, data: template });
  } catch (error) {
    logger.error({ err: error }, 'Create report template error:');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to save trip sheet format' } });
  }
};

export const updateReportTemplate = async (req: Request, res: Response) => {
  try {
    const existing = await prisma.reportTemplate.findFirst({ where: { id: req.params.id as string, deletedAt: null } });
    if (!existing) return notFound(res);

    const parsed = updateBody.safeParse(req.body);
    if (!parsed.success) return validationError(res, parsed.error);
    const { name, rate_category, layout } = parsed.data;

    const source = specOf(existing).source;
    if (layout !== undefined) {
      const fieldError = checkLayoutFields(layout as TemplateLayout, source);
      if (fieldError) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: fieldError } });
    }

    const data: any = { updated_by: (req as any).user?.id, version: existing.version + 1 };
    if (name !== undefined) data.name = name;
    if (rate_category !== undefined && source !== 'statement') data.rate_category = rate_category;
    if (layout !== undefined) data.layout = layout;
    if (req.file) {
      data.original_filename = req.file.originalname;
      data.file_data = req.file.buffer;
      data.file_size = req.file.size;
    }

    const template = await prisma.reportTemplate.update({
      where: { id: existing.id },
      data,
      select: summarySelect,
    });
    res.json({ success: true, data: template });
  } catch (error) {
    logger.error({ err: error }, 'Update report template error:');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to update trip sheet format' } });
  }
};

export const deleteReportTemplate = async (req: Request, res: Response) => {
  try {
    const existing = await prisma.reportTemplate.findFirst({ where: { id: req.params.id as string, deletedAt: null } });
    if (!existing) return notFound(res);
    await prisma.reportTemplate.update({
      where: { id: existing.id },
      data: { deletedAt: new Date(), deleted_by: (req as any).user?.id, isActive: false },
    });
    res.json({ success: true, data: { id: existing.id } });
  } catch (error) {
    logger.error({ err: error }, 'Delete report template error:');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to delete trip sheet format' } });
  }
};

/* ─── Preview & generate ──────────────────────────────────────────────────── */
class RunError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

function dateText(d: Date | string | null | undefined, timeZone: string): string {
  if (!d) return '';
  // A picked calendar day ('2026-08-01') is already local — don't shift it through UTC.
  const day = typeof d === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(d) : null;
  if (day) return `${day[3]}/${day[2]}/${day[1]}`;
  return new Intl.DateTimeFormat('en-GB', { timeZone, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(d));
}

/** What a run exports: a saved format's settings, or a standard export's. */
interface RunSpec {
  source: ReportSource;
  /** null only for an old shared format, which can only run from an invoice. */
  customerId: string | null;
  lineType?: string;
}

const FILE_SLUG: Record<ReportSource, string> = { trips: 'trip_sheet', statement: 'statement', rates: 'rates' };
const safeName = (s: string) => s.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');

async function deploymentTz() {
  const settings = await prisma.settings.findUnique({ where: { id: 'singleton' }, select: { timezone: true } });
  return settings?.timezone || 'Asia/Riyadh';
}

async function customerNameOf(customerId: string) {
  const customer = await prisma.customer.findUnique({ where: { id: customerId }, select: { name: true } });
  if (!customer) throw new RunError(404, 'NOT_FOUND', 'Customer not found');
  return customer.name;
}

/**
 * Resolves the rows a run covers plus the `{{token}}` values for the sheet's
 * heading cells.
 *  - trips: `{ invoiceId }` takes exactly the invoice's trips; `{ startDate, endDate }` the customer's trips in that range.
 *  - statement: `{ startDate, endDate }` — opening balance carried in, running balance per row.
 *  - rates: the customer's active quotations; dates are ignored.
 */
async function resolveRun(spec: RunSpec, body: unknown) {
  const parsed = runBody.safeParse(body ?? {});
  if (!parsed.success) throw new RunError(400, 'VALIDATION_ERROR', 'Send an invoiceId, or a startDate and endDate (YYYY-MM-DD)');
  const run = parsed.data;
  const tz = await deploymentTz();
  const tokens: Record<string, string> = { generated_on: dateText(new Date(), tz) };
  const range = 'startDate' in run ? run : null;

  if (spec.source !== 'trips') {
    if ('invoiceId' in run) throw new RunError(400, 'VALIDATION_ERROR', 'Only a trips format can be filled from an invoice');
    if (!spec.customerId) throw new RunError(400, 'NO_CUSTOMER', 'This format isn’t linked to a customer');
    const customerName = await customerNameOf(spec.customerId);
    tokens.customer = customerName;

    if (spec.source === 'statement') {
      if (!range) throw new RunError(400, 'VALIDATION_ERROR', 'Pick the statement period');
      const { rows, openingBalance, closingBalance } = await fetchStatementRows(spec.customerId, range.startDate, range.endDate);
      Object.assign(tokens, {
        period_from: dateText(range.startDate, tz),
        period_to: dateText(range.endDate, tz),
        period: `${dateText(range.startDate, tz)} - ${dateText(range.endDate, tz)}`,
        row_count: String(rows.length),
        opening_balance: openingBalance.toFixed(2),
        closing_balance: closingBalance.toFixed(2),
      });
      return {
        rows: rows as ReportRow[],
        tokens,
        summary: { rows: rows.length, openingBalance, closingBalance },
        months: { from: range.startDate.slice(0, 7), to: range.endDate.slice(0, 7) },
        filename: `${safeName(customerName)}_statement_${range.startDate}_to_${range.endDate}.xlsx`,
      };
    }

    const rows = await fetchRateRows(spec.customerId, spec.lineType);
    tokens.row_count = String(rows.length);
    return {
      rows: rows as ReportRow[],
      tokens,
      months: undefined,
      summary: { rows: rows.length },
      filename: `${safeName(customerName)}_rates_${new Date().toISOString().slice(0, 10)}.xlsx`,
    };
  }

  const lineType = spec.lineType;
  let filters: TripReportFilters;
  let customerName: string;
  let fileLabel: string;

  if ('invoiceId' in run) {
    const invoice = await prisma.invoice.findUnique({
      where: { id: run.invoiceId },
      select: {
        id: true, ref_id: true, customerId: true, invoice_date: true, due_date: true, total_amount: true,
        customer: { select: { name: true } },
        lines: { select: { tripId: true, tripChargeId: true, amount: true, tax_amount: true } },
        trips: { select: { id: true } },
      },
    });
    if (!invoice) throw new RunError(404, 'NOT_FOUND', 'Invoice not found');
    if (spec.customerId && spec.customerId !== invoice.customerId) {
      throw new RunError(400, 'CUSTOMER_MISMATCH', "This format belongs to a different customer than the invoice");
    }
    // Draft invoices only link trips through their lines; issued ones also set Trip.invoiceId.
    const tripIds = [...new Set([...invoice.lines.map((l) => l.tripId), ...invoice.trips.map((t) => t.id)].filter((x): x is string => !!x))];
    if (tripIds.length === 0) throw new RunError(400, 'NO_TRIPS', 'This invoice has no trip lines to put in a trip sheet');

    const billed = new Map<string, { freight: number; charges: number; vat: number }>();
    for (const l of invoice.lines) {
      if (!l.tripId) continue;
      const b = billed.get(l.tripId) ?? { freight: 0, charges: 0, vat: 0 };
      b[l.tripChargeId ? 'charges' : 'freight'] += Number(l.amount);
      b.vat += Number(l.tax_amount);
      billed.set(l.tripId, b);
    }
    filters = { tripIds, lineType, billed };
    customerName = invoice.customer.name;
    fileLabel = invoice.ref_id || invoice.id.slice(0, 8);
    Object.assign(tokens, {
      invoice_no: invoice.ref_id ?? '',
      invoice_date: dateText(invoice.invoice_date, tz),
      due_date: dateText(invoice.due_date, tz),
      invoice_total: Number(invoice.total_amount).toFixed(2),
    });
  } else {
    if (!range) throw new RunError(400, 'VALIDATION_ERROR', 'Send an invoiceId, or a startDate and endDate (YYYY-MM-DD)');
    const { startDate, endDate, status } = range;
    // A customer's own format always runs for that customer. A shared format (one layout for
    // everyone) runs for the customer picked in the body, or for every customer when none is.
    const customerId = spec.customerId ?? range.customerId;
    filters = { customerId, startDate, endDate, status, lineType };
    customerName = customerId ? await customerNameOf(customerId) : ALL_CUSTOMERS;
    fileLabel = startDate === endDate ? startDate : `${startDate}_to_${endDate}`;
  }

  const rows = await fetchTripRows(filters);
  const dates = rows.map((r) => new Date(r.date as Date).getTime()).filter((t) => !Number.isNaN(t));
  const periodFrom = range ? range.startDate : dates.length ? new Date(Math.min(...dates)) : null;
  const periodTo = range ? range.endDate : dates.length ? new Date(Math.max(...dates)) : null;
  const total = rows.reduce((sum, r) => sum + Number(r.total_amount ?? 0), 0);

  Object.assign(tokens, {
    customer: customerName,
    period_from: dateText(periodFrom, tz),
    period_to: dateText(periodTo, tz),
    period: periodFrom && periodTo ? `${dateText(periodFrom, tz)} - ${dateText(periodTo, tz)}` : '',
    row_count: String(rows.length),
    trip_count: String(rows.length),
    total: total.toFixed(2),
  });

  // Rows carry their own day at 00:00 UTC, so the month is read as written
  const monthOf = (d: Date | string) => (typeof d === 'string' ? d : d.toISOString()).slice(0, 7);
  const [first, last] = dates.length ? [new Date(Math.min(...dates)), new Date(Math.max(...dates))] : [periodFrom, periodTo];
  return {
    rows: rows as ReportRow[],
    tokens,
    months: first && last ? { from: monthOf(first), to: monthOf(last) } : undefined,
    summary: { rows: rows.length, amount: total },
    filename: `${safeName(customerName) || 'trip'}_${FILE_SLUG.trips}_${safeName(fileLabel)}.xlsx`,
  };
}

const specOf = (t: { source: string; customerId: string | null; rate_category: string | null }): RunSpec => ({
  source: (REPORT_SOURCES as readonly string[]).includes(t.source) ? (t.source as ReportSource) : 'trips',
  customerId: t.customerId,
  // rate_category is the legacy column name for the trip's line type.
  lineType: t.rate_category ?? undefined,
});

function sendXlsx(res: Response, filename: string, buffer: Buffer | Uint8Array) {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.send(Buffer.from(buffer));
}

function runFailure(res: Response, error: unknown, what: string) {
  if (error instanceof RunError) {
    return res.status(error.status).json({ success: false, error: { code: error.code, message: error.message } });
  }
  logger.error({ err: error }, `${what} error:`);
  return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: `Failed to ${what.toLowerCase()}` } });
}

/* A preview is the file's columns and its first rows as text, so the phone can show what the
 * sheet will hold before anyone downloads or sends it. */
const PREVIEW_ROWS = 200;
type PreviewColumn = { label: string; key?: string; value?: string; type?: string };
const FIELD_TYPE = new Map<string, string>(Object.values(REPORT_FIELDS_BY_SOURCE).flatMap((fs) => fs.map((f) => [f.key, f.type] as [string, string])));

function previewCell(v: unknown, type: string | undefined, tz: string): string {
  if (v === null || v === undefined || v === '') return '';
  if (type === 'date') return dateText(v as Date | string, tz);
  if (type === 'money') return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return String(v);
}

async function previewTable(columns: PreviewColumn[], rows: ReportRow[]) {
  const tz = await deploymentTz();
  return {
    columns: columns.map((c) => ({ label: c.label, type: c.type ?? 'string' })),
    rows: rows.slice(0, PREVIEW_ROWS).map((r) =>
      columns.map((c) => (c.key ? previewCell((r as Record<string, unknown>)[c.key], c.type, tz) : c.value ?? ''))
    ),
    total_rows: rows.length,
  };
}

/** A format saved before VAT could be filled left the customer's VAT columns empty: fill them. */
function withVat(layout: TemplateLayout, source: string): TemplateLayout {
  if (source !== 'trips') return layout;
  return {
    ...layout,
    columns: layout.columns.map((c) => {
      const key = c.source.kind === 'blank' ? suggestField(c.headerText, 'trips') : null;
      return key && VAT_FIELDS.has(key) ? { ...c, source: { kind: 'field' as const, key } } : c;
    }),
  };
}

/** The columns a saved layout fills: mapped fields and fixed values (formulas and blanks are left to Excel). */
const layoutColumns = (layout: TemplateLayout): PreviewColumn[] =>
  layout.columns.flatMap((c): PreviewColumn[] => {
    if (c.source.kind === 'field') return [{ label: c.headerText || c.source.key, key: c.source.key, type: FIELD_TYPE.get(c.source.key) }];
    if (c.source.kind === 'const') return [{ label: c.headerText, value: c.source.value }];
    return [];
  });

/** Row count (and total / balance) for a format's run, plus a table of what the file will hold. */
export const previewReportTemplate = async (req: Request, res: Response) => {
  try {
    const template = await prisma.reportTemplate.findFirst({ where: { id: req.params.id as string, deletedAt: null } });
    if (!template) return notFound(res);
    const { summary, rows, filename } = await resolveRun(specOf(template), req.body);
    const layout = withVat(template.layout as unknown as TemplateLayout, specOf(template).source);
    const table = await previewTable(layoutColumns(layout), rows);
    res.json({ success: true, data: { ...summary, filename, layout: template.name, sheets: [{ name: layout.sheetName.trim() || 'Sheet', ...table }] } });
  } catch (error) {
    runFailure(res, error, 'Preview export');
  }
};

export const generateReportTemplate = async (req: Request, res: Response) => {
  try {
    const template = await prisma.reportTemplate.findFirst({ where: { id: req.params.id as string, deletedAt: null } });
    if (!template) return notFound(res);

    const { rows, tokens, months, filename } = await resolveRun(specOf(template), req.body);
    const layout = withVat(template.layout as unknown as TemplateLayout, specOf(template).source);
    const buffer = generateFromTemplate(Buffer.from(template.file_data), layout, rows, { tokens: { ...layout.tokens, ...tokens }, months });
    sendXlsx(res, filename, buffer);
  } catch (error) {
    runFailure(res, error, 'Generate export');
  }
};

const summaryBody = z.object({
  customerId: z.string().uuid().optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/**
 * What each data type holds for a customer over a period — the group
 * headers on Customer → Excel exports ("83 trips · SAR 60,392").
 */
export const summarizeCustomerExports = async (req: Request, res: Response) => {
  try {
    const parsed = summaryBody.safeParse(req.body ?? {});
    if (!parsed.success) return validationError(res, parsed.error);
    const { customerId, startDate, endDate } = parsed.data;
    const range = { startDate, endDate };
    // No customer = the whole company: only a trip sheet exists at that level.
    if (!customerId) {
      const trips = (await resolveRun({ source: 'trips', customerId: null }, range)).summary;
      return res.json({ success: true, data: { trips } });
    }
    const [trips, statement, rates] = await Promise.all(
      REPORT_SOURCES.map((source) => resolveRun({ source, customerId }, range).then((r) => r.summary))
    );
    res.json({ success: true, data: { trips, statement, rates } });
  } catch (error) {
    runFailure(res, error, 'Summarize exports');
  }
};

const standardBody = z.object({
  // Optional for trips (left out = every customer); statement and rates need one.
  customerId: z.string().uuid().optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** Trips only: exactly this invoice's trips (a draft's too), to send for confirmation. */
  invoiceId: z.string().uuid().optional(),
  /** The columns to put in, in this order (field keys). Left out = every column. */
  columns: z.array(z.string().max(40)).max(60).optional(),
});

/**
 * The standard sheet's columns: the ones picked, in the picked order, else all of them. Driver
 * payout and balance are MERCON-internal; a standard export goes to the customer.
 */
function standardFields(source: ReportSource, columns?: string[], forInvoice = false) {
  const open = REPORT_FIELDS_BY_SOURCE[source].filter((f) => !INTERNAL_FIELDS.has(f.key));
  // These say another field again in a customer's wording; only their own format or a pick wants them
  if (!columns) return open.filter((f) => !WORDED_FIELDS.has(f.key) && (forInvoice || !VAT_FIELDS.has(f.key)));
  const picked = columns.map((k) => open.find((f) => f.key === k)).filter((f): f is (typeof open)[number] => !!f);
  if (!picked.length) throw new RunError(400, 'NO_COLUMNS', 'Pick at least one column');
  return [...new Map(picked.map((f) => [f.key, f])).values()];
}

/** What MERCON's standard sheet will hold, before it is downloaded. */
export const previewStandardExport = async (req: Request, res: Response) => {
  try {
    const source = req.params.source as ReportSource;
    if (!(REPORT_SOURCES as readonly string[]).includes(source)) return notFound(res, 'Export type');
    const parsed = standardBody.safeParse(req.body ?? {});
    if (!parsed.success) return validationError(res, parsed.error);
    const { customerId, startDate, endDate, columns } = parsed.data;
    if (!customerId && source !== 'trips') throw new RunError(400, 'NO_CUSTOMER', 'Pick a customer for a statement or rates');
    const fields = standardFields(source, columns);
    const { rows, summary, filename } = await resolveRun({ source, customerId: customerId ?? null }, startDate && endDate ? { startDate, endDate } : {});
    const table = await previewTable(fields.map((f) => ({ label: f.label, key: f.key, type: f.type })), rows);
    res.json({ success: true, data: { ...summary, filename, layout: isMercon() ? 'Mercon sheet' : 'Standard sheet', sheets: [{ name: 'Export', ...table }] } });
  } catch (error) {
    runFailure(res, error, 'Preview standard export');
  }
};

/**
 * MERCON's own layout for a data type, for a customer without an uploaded
 * format: a title, then one column per field of that type.
 */
export const generateStandardExport = async (req: Request, res: Response) => {
  try {
    const source = req.params.source as ReportSource;
    if (!(REPORT_SOURCES as readonly string[]).includes(source)) return notFound(res, 'Export type');
    const parsed = standardBody.safeParse(req.body ?? {});
    if (!parsed.success) return validationError(res, parsed.error);
    const { customerId, startDate, endDate, columns } = parsed.data;
    if (!customerId && source !== 'trips') throw new RunError(400, 'NO_CUSTOMER', 'Pick a customer for a statement or rates');

    const fields = standardFields(source, columns, !!parsed.data.invoiceId);
    const { rows, tokens, filename } = await resolveRun({ source, customerId: customerId ?? null }, parsed.data.invoiceId ? { invoiceId: parsed.data.invoiceId } : startDate && endDate ? { startDate, endDate } : {});
    const buffer = await buildStandardWorkbook({
      totals: source === 'trips',
      title: `${tokens.customer} — ${REPORT_SOURCE_LABELS[source]}`,
      subtitle: [tokens.period, source === 'statement' ? `Opening balance ${tokens.opening_balance} · Closing balance ${tokens.closing_balance}` : '']
        .filter(Boolean)
        .join(' · '),
      fields,
      rows,
    });
    sendXlsx(res, filename, buffer);
  } catch (error) {
    runFailure(res, error, 'Generate standard export');
  }
};

const overallBody = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
}).refine((b) => b.startDate <= b.endDate, 'The start date is after the end date');
const overallFile = (b: { startDate: string; endDate: string }) =>
  `overall_trip_sheet_${b.startDate === b.endDate ? b.startDate : `${b.startDate}_to_${b.endDate}`}.xlsx`;

/** What the overall trip sheet (every company, services/reports/overallTripSheet) will hold, with its totals. */
export const previewOverallTripSheet = async (req: Request, res: Response) => {
  try {
    const parsed = overallBody.safeParse(req.body ?? {});
    if (!parsed.success) return validationError(res, parsed.error);
    const rows = await loadOverallRows(parsed.data);
    const columns = overallColumns(rows);
    const totals = overallTotals(rows);
    const cell = (v: unknown, type: string) =>
      type === 'money' ? Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }) : type === 'date' ? String(v).split('-').reverse().join('/') : String(v ?? '');
    res.json({
      success: true,
      data: {
        filename: overallFile(parsed.data), layout: 'Overall trip sheet', rows: rows.length, amount: totals.total, totals,
        // Trips with no price count as zero on the sheet: named, so the office can fill them in.
        unpriced: rows.filter((r) => r.billing <= 0).map((r) => r.tripRef).filter(Boolean),
        sheets: [{
          name: 'Trip sheet',
          columns: columns.map((c) => ({ label: c.label, type: c.type })),
          rows: rows.slice(0, PREVIEW_ROWS).map((r) => columns.map((c) => cell(r[c.key], c.type))),
          total_rows: rows.length,
        }],
      },
    });
  } catch (error) {
    runFailure(res, error, 'Preview overall trip sheet');
  }
};

export const generateOverallTripSheet = async (req: Request, res: Response) => {
  try {
    const parsed = overallBody.safeParse(req.body ?? {});
    if (!parsed.success) return validationError(res, parsed.error);
    sendXlsx(res, overallFile(parsed.data), await overallWorkbook(await loadOverallRows(parsed.data)));
  } catch (error) {
    runFailure(res, error, 'Generate overall trip sheet');
  }
};
