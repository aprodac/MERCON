/**
 * Quotations as a styled Excel workbook, built on the server so the operator
 * app can send it straight from the phone. Same look as the web dashboard's
 * export (frontend/web-dashboard/src/utils/quotationWorkbook.ts): orange header,
 * zebra rows, frozen header and filters on, one sheet per company and — with
 * more than one company — an "All companies" sheet first whose names link to
 * each company's sheet. Extra charges sit under each company's rates.
 *
 * `driverPay: false` makes a customer-facing file: no driver pay or TT columns and
 * only rates, nothing internal.
 */
import ExcelJS from 'exceljs';
import { formatQuotationRef, lineTypeLabel, normalizeLineTypeToken } from '@mercon/shared-types';

const C = {
  orange: 'FFE8450F',
  orangeDark: 'FFB93A0C',
  ink: 'FF1E293B',
  subtle: 'FF64748B',
  border: 'FFE2E8F0',
  zebra: 'FFF8FAFC',
  band: 'FFF1F5F9',
  good: 'FF166534',
  goodBg: 'FFDCFCE7',
  warn: 'FF92400E',
  warnBg: 'FFFEF3C7',
  bad: 'FF991B1B',
  badBg: 'FFFEE2E2',
  monthly: 'FF047857',
} as const;

export interface WbQuotation {
  quotation_number: number | null;
  name: string;
  line_type: string | null;
  operation_type: string | null;
  pricing_basis: string | null;
  rate: unknown;
  driver_payout: unknown;
  currency: string;
  vehicle_class: string | null;
  source_vehicle_label: string | null;
  valid_from: Date | null;
  valid_to: Date | null;
  is_active: boolean;
  /** Saved transit times: undefined = no such leg, null = not set. Only in the team's own file. */
  tt_min?: number | null;
  back_tt_min?: number | null;
  stops: { sequence: number; source_label: string | null; location: { name: string } | null }[];
}

export interface WbCharge {
  charge_type: string;
  unit: string | null;
  vehicle_type: string | null;
  rate: unknown;
  quotation: { quotation_number: number | null } | null;
}

export interface WbCompany {
  name: string;
  quotations: WbQuotation[];
  charges: WbCharge[];
}

const TRUCK_ORDER = ['3-4 TON', '5 TON', '8 TON', '10 TON', '20 TON', '40 FEET'];
const truckRank = (v?: string | null) => { const i = TRUCK_ORDER.indexOf(String(v || '').toUpperCase()); return i < 0 ? 99 : i; };
const thin = (argb: string) => ({ style: 'thin' as const, color: { argb } });
const box = (argb: string) => ({ top: thin(argb), bottom: thin(argb), left: thin(argb), right: thin(argb) });
const norm = (v?: string | null) => String(v || '').trim().toLowerCase().replace(/_/g, ' ');
/** Place names: "DAMMAM" / "dammam" → "Dammam"; mixed case is kept. Company names are never re-cased. */
const tidy = (v: string) => (v === v.toLowerCase() || v === v.toUpperCase() ? v.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : v);
const font = (extra: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: 'Calibri', size: 10, color: { argb: C.ink }, ...extra });
const fill = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

export const isMonthly = (q: WbQuotation) => {
  const basis = norm(q.pricing_basis);
  if (basis === 'per month') return true;
  if (basis === 'per trip') return false;
  return norm(q.operation_type).includes('monthly');
};

function stopNames(q: WbQuotation): string[] {
  const stops = [...q.stops].sort((a, b) => a.sequence - b.sequence);
  if (stops.length) return stops.map((s) => tidy(s.location?.name || s.source_label || 'Place'));
  return q.name.split(/\s*->\s*/).map(tidy);
}

/** Not bookable today: switched off, expired, or not started yet. */
function offLabel(q: WbQuotation, now: Date): string | null {
  if (!q.is_active) return 'Not active';
  if (q.valid_to && q.valid_to < now) return 'Expired';
  if (q.valid_from && q.valid_from > now) return 'Not started';
  return null;
}

/** Excel sheet names: ≤31 chars, none of \ / ? * [ ] :, unique in the workbook. */
function sheetNameFor(name: string, used: Set<string>) {
  const base = name.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Company';
  let candidate = base;
  for (let i = 2; used.has(candidate.toLowerCase()); i++) candidate = `${base.slice(0, 31 - String(i).length - 1)} ${i}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

function sortQuotations(list: WbQuotation[]) {
  return [...list].sort((a, b) => {
    const ma = Number(isMonthly(a)), mb = Number(isMonthly(b));
    if (ma !== mb) return ma - mb;
    return stopNames(a).join(' > ').localeCompare(stopNames(b).join(' > '))
      || String(a.line_type || '').localeCompare(String(b.line_type || ''))
      || truckRank(a.vehicle_class) - truckRank(b.vehicle_class)
      || Number(a.rate ?? 0) - Number(b.rate ?? 0);
  });
}

const NOT_SET = 'Not set';
const TT_FORMAT = '[h]" h "mm" min"';
/** As an Excel time, so it sorts and adds up. */
const ttCell = (min?: number | null) => (min === undefined ? null : min === null ? NOT_SET : min / 1440);

type Col = { key: string; header: string; width: number; money?: boolean; date?: boolean; time?: boolean; center?: boolean };

function columns(driverPay: boolean): Col[] {
  return [
    { key: 'ref', header: 'QT No.', width: 10, center: true },
    { key: 'from', header: 'From', width: 20 },
    { key: 'via', header: 'Via', width: 22 },
    { key: 'to', header: 'To', width: 20 },
    { key: 'truck', header: 'Truck', width: 11, center: true },
    { key: 'line', header: 'Trip type', width: 16 },
    { key: 'op', header: 'Billing', width: 11, center: true },
    { key: 'rate', header: 'Rate', width: 13, money: true },
    { key: 'per', header: 'Per', width: 8, center: true },
    ...(driverPay ? [
      { key: 'pay', header: 'Driver pay', width: 13, money: true },
      { key: 'tt', header: 'TT', width: 13, time: true, center: true },
      { key: 'back_tt', header: 'Back TT', width: 13, time: true, center: true },
    ] : []),
    { key: 'from_d', header: 'Valid from', width: 13, date: true },
    { key: 'to_d', header: 'Valid to', width: 13, date: true },
    { key: 'status', header: 'Status', width: 12, center: true },
  ];
}

function title(ws: ExcelJS.Worksheet, cols: number, text: string, sub: string) {
  ws.mergeCells(1, 1, 1, cols);
  Object.assign(ws.getCell(1, 1), { value: text, font: font({ size: 16, bold: true }), alignment: { vertical: 'middle' } });
  ws.getRow(1).height = 28;
  ws.mergeCells(2, 1, 2, cols);
  Object.assign(ws.getCell(2, 1), { value: sub, font: font({ italic: true, color: { argb: C.subtle } }) });
  ws.getRow(3).height = 6;
}

function headRow(ws: ExcelJS.Worksheet, row: number, heads: string[]) {
  const r = ws.getRow(row);
  heads.forEach((h, i) => {
    const cell = r.getCell(i + 1);
    cell.value = h;
    cell.font = font({ size: 11, bold: true, color: { argb: 'FFFFFFFF' } });
    cell.fill = fill(C.orange);
    cell.border = box(C.orangeDark);
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  r.height = 22;
}

const dayText = (d: Date, tz: string) => d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: tz });

function companySheet(wb: ExcelJS.Workbook, sheetName: string, c: WbCompany, o: { driverPay: boolean; now: Date; tz: string; issuer: string }) {
  const cols = columns(o.driverPay);
  const ws = wb.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
    properties: { tabColor: { argb: C.orange } },
  });
  cols.forEach((col, i) => { ws.getColumn(i + 1).width = col.width; });

  const qs = sortQuotations(c.quotations);
  const monthly = qs.filter(isMonthly).length;
  const bits = [`${qs.length} ${qs.length === 1 ? 'rate' : 'rates'}`, `${qs.length - monthly} per trip`, `${monthly} monthly`];
  if (o.driverPay) bits.push(`${qs.filter((q) => q.driver_payout != null).length} with driver pay`);
  title(ws, cols.length, c.name, `${bits.join(' · ')} · ${o.issuer} · ${dayText(o.now, o.tz)}`);
  headRow(ws, 4, cols.map((col) => col.header));

  qs.forEach((q, idx) => {
    const names = stopNames(q);
    const off = offLabel(q, o.now);
    const m = isMonthly(q);
    const pay = q.driver_payout != null && !isNaN(Number(q.driver_payout)) ? Number(q.driver_payout) : null;
    const lt = normalizeLineTypeToken(q.line_type);
    const values: Record<string, string | number | Date | null> = {
      ref: formatQuotationRef(q.quotation_number) || '',
      from: names[0] || '',
      via: names.slice(1, -1).join(' → ') || null,
      to: names.length > 1 ? names[names.length - 1] : names[0] || '',
      truck: q.vehicle_class || q.source_vehicle_label || '',
      line: lt ? lineTypeLabel(lt) : q.line_type || 'Single Trip',
      op: m ? 'Monthly' : 'Extra',
      rate: Number(q.rate ?? 0),
      per: m ? 'month' : 'trip',
      pay,
      tt: ttCell(q.tt_min),
      back_tt: ttCell(q.back_tt_min),
      from_d: q.valid_from,
      to_d: q.valid_to,
      status: off || 'Active',
    };
    const row = ws.getRow(5 + idx);
    cols.forEach((col, i) => {
      const cell = row.getCell(i + 1);
      cell.value = values[col.key];
      cell.border = box(C.border);
      cell.font = font();
      cell.alignment = { vertical: 'middle', horizontal: col.money ? 'right' : col.center ? 'center' : 'left' };
      if (col.money) cell.numFmt = `"${q.currency || 'SAR'}" #,##0.00`;
      if (col.date) cell.numFmt = 'dd mmm yyyy';
      if (col.time) cell.numFmt = TT_FORMAT;
      if (col.time && cell.value === NOT_SET) cell.font = font({ size: 9, italic: true, color: { argb: C.subtle } });
      if (idx % 2 === 1) cell.fill = fill(C.zebra);
    });
    const at = (key: string) => row.getCell(cols.findIndex((col) => col.key === key) + 1);
    if (m) at('op').font = font({ bold: true, color: { argb: C.monthly } });
    at('rate').font = font({ bold: true });
    if (o.driverPay && pay == null) Object.assign(at('pay'), { value: 'Not set', font: font({ size: 9, italic: true, color: { argb: C.bad } }) });
    const [fg, bg] = off == null ? [C.good, C.goodBg] : off === 'Expired' ? [C.bad, C.badBg] : [C.warn, C.warnBg];
    Object.assign(at('status'), { font: font({ bold: true, color: { argb: fg } }), fill: fill(bg) });
    row.height = 18;
  });

  const lastRow = 4 + Math.max(qs.length, 1);
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: lastRow, column: cols.length } };

  // Extra charges for this company, under its rates.
  if (c.charges.length) {
    let r = lastRow + 3;
    ws.mergeCells(r, 1, r, 4);
    Object.assign(ws.getCell(r, 1), { value: 'Extra charges', font: font({ size: 12, bold: true }) });
    r++;
    const spans: Array<[number, number]> = [[1, 3], [4, 4], [5, 5], [6, 7], [8, 9]];
    const put = (row: number, values: Array<string | number | null>, header: boolean) => {
      values.forEach((v, i) => {
        const [c1, c2] = spans[i];
        if (c2 > c1) ws.mergeCells(row, c1, row, c2);
        const cell = ws.getCell(row, c1);
        cell.value = v;
        cell.font = font({ bold: header });
        cell.alignment = { vertical: 'middle', horizontal: i === 4 ? 'right' : 'left' };
        if (!header && i === 4) cell.numFmt = '"SAR" #,##0.00';
        for (let k = c1; k <= c2; k++) {
          ws.getCell(row, k).border = box(C.border);
          if (header) ws.getCell(row, k).fill = fill(C.band);
        }
      });
      ws.getRow(row).height = 18;
    };
    put(r, ['Charge', 'Unit', 'Truck', 'Applies to', 'Price'], true);
    for (const rule of [...c.charges].sort((x, y) => x.charge_type.localeCompare(y.charge_type))) {
      put(++r, [
        rule.charge_type,
        rule.unit || null,
        rule.vehicle_type || 'All',
        rule.quotation ? formatQuotationRef(rule.quotation.quotation_number) || 'One route' : 'All routes',
        Number(rule.rate ?? 0),
      ], false);
    }
  }
}

function overviewSheet(ws: ExcelJS.Worksheet, list: WbCompany[], names: string[], o: { driverPay: boolean; now: Date; tz: string; issuer: string }) {
  const heads = ['Company', 'Rates', 'Per trip', 'Monthly', ...(o.driverPay ? ['Driver pay set'] : []), 'Lowest trip rate', 'Highest trip rate', 'Trucks', 'Extra charges'];
  const widths = [34, 9, 10, 10, ...(o.driverPay ? [14] : []), 16, 16, 34, 13];
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  const total = list.reduce((n, c) => n + c.quotations.length, 0);
  title(ws, heads.length, 'Quotations', `${list.length} companies · ${total} rates · ${o.issuer} · ${dayText(o.now, o.tz)} · tap a company to open its sheet`);
  headRow(ws, 4, heads);

  const moneyCols = new Set(o.driverPay ? [5, 6] : [4, 5]);
  list.forEach((c, i) => {
    const monthly = c.quotations.filter(isMonthly).length;
    const trip = c.quotations.filter((q) => !isMonthly(q)).map((q) => Number(q.rate ?? 0));
    const trucks = [...new Set(c.quotations.map((q) => q.vehicle_class).filter(Boolean) as string[])].sort((a, b) => truckRank(a) - truckRank(b) || a.localeCompare(b)).join(', ');
    const vals: Array<string | number | null> = [
      c.name, c.quotations.length, c.quotations.length - monthly, monthly,
      ...(o.driverPay ? [c.quotations.filter((q) => q.driver_payout != null).length] : []),
      trip.length ? Math.min(...trip) : null, trip.length ? Math.max(...trip) : null, trucks || '—', c.charges.length,
    ];
    const row = ws.getRow(5 + i);
    vals.forEach((v, j) => {
      const cell = row.getCell(j + 1);
      cell.value = v;
      cell.border = box(C.border);
      cell.font = font();
      cell.alignment = { vertical: 'middle', horizontal: j === 0 || j === heads.length - 2 ? 'left' : moneyCols.has(j) ? 'right' : 'center' };
      if (moneyCols.has(j)) cell.numFmt = '"SAR" #,##0';
      if (i % 2 === 1) cell.fill = fill(C.zebra);
    });
    Object.assign(row.getCell(1), {
      value: { text: c.name, hyperlink: `#'${names[i].replace(/'/g, "''")}'!A1` },
      font: font({ bold: true, underline: true, color: { argb: C.orangeDark } }),
    });
    row.height = 18;
  });

  const sum = (f: (c: WbCompany) => number) => list.reduce((n, c) => n + f(c), 0);
  const totals: Array<string | number> = [
    'Total', total, sum((c) => c.quotations.filter((q) => !isMonthly(q)).length), sum((c) => c.quotations.filter(isMonthly).length),
    ...(o.driverPay ? [sum((c) => c.quotations.filter((q) => q.driver_payout != null).length)] : []), '', '', '', sum((c) => c.charges.length),
  ];
  const tr = ws.getRow(5 + list.length);
  totals.forEach((v, j) => {
    const cell = tr.getCell(j + 1);
    cell.value = v;
    cell.font = font({ bold: true });
    cell.fill = fill(C.band);
    cell.border = { ...box(C.border), top: { style: 'medium', color: { argb: C.subtle } } };
    cell.alignment = { horizontal: j === 0 ? 'left' : 'center' };
  });
}

export function buildQuotationWorkbook(companies: WbCompany[], opts: { driverPay: boolean; issuer: string; timezone: string; now?: Date }): ExcelJS.Workbook {
  const o = { driverPay: opts.driverPay, now: opts.now ?? new Date(), tz: opts.timezone, issuer: opts.issuer };
  const wb = new ExcelJS.Workbook();
  wb.creator = opts.issuer;
  wb.created = o.now;

  const list = companies.filter((c) => c.quotations.length || c.charges.length).sort((a, b) => a.name.localeCompare(b.name));
  const used = new Set<string>();
  const overview = list.length > 1
    ? wb.addWorksheet(sheetNameFor('All companies', used), { views: [{ state: 'frozen', ySplit: 4 }], properties: { tabColor: { argb: C.ink } }, pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } })
    : null;
  const names = list.map((c) => sheetNameFor(c.name, used));
  list.forEach((c, i) => companySheet(wb, names[i], c, o));
  if (overview) overviewSheet(overview, list, names, o);
  return wb;
}
