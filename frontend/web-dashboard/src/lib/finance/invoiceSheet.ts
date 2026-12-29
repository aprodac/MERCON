/**
 * Filling an invoice from the Excel sheet the customer confirmed. Reads any layout with a header
 * row (MERCON's own sheet, the customer's, or an invoice-style list), then plans what each row
 * becomes: a trip on the invoice, a typed line, or nothing, with the reason.
 */
import type ExcelJS from 'exceljs';
import type { TemplateLayout } from '@mercon/shared-types';
import type { SheetMatch, SheetMatchRow, SheetTrip } from '@/services/financeService';

export const SHEET_FIELDS = [
  { key: 'ref', label: 'Trip / job no.' },
  { key: 'awb', label: 'AWB' },
  { key: 'date', label: 'Date' },
  { key: 'plate', label: 'Truck plate' },
  { key: 'vehicle', label: 'Truck size' },
  { key: 'from', label: 'From' },
  { key: 'to', label: 'To' },
  { key: 'description', label: 'Description' },
  { key: 'qty', label: 'Quantity' },
  { key: 'amount', label: 'Price before VAT' },
  { key: 'charges', label: 'Extra charges' },
  { key: 'total', label: 'Total before VAT' },
] as const;
export type SheetField = (typeof SHEET_FIELDS)[number]['key'];
/** Column index of each field found on the sheet. */
export type SheetColumns = Partial<Record<SheetField, number>>;

export interface SheetTab {
  name: string;
  /** Header texts by column; empty string for a column without one. */
  headers: string[];
  /** Index of the header row in `cells`. */
  headerRow: number;
  /** Every row of the tab; index 0 is Excel's row 1. */
  cells: (string | number | null)[][];
  columns: SheetColumns;
}

export interface SheetLine {
  /** Excel's row number. */
  row: number;
  ref: string | null;
  awb: string | null;
  date: string | null;
  plate: string | null;
  description: string;
  qty: number;
  /** Per unit, before VAT. */
  amount: number | null;
  amount_is_total: boolean;
  charges: number | null;
}

/* ───────── Reading ───────── */

const ymd = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** A date cell as YYYY-MM-DD. Text is read day first, as written in Saudi Arabia. */
export function sheetDate(v: string | number | null | undefined): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v > 30000 && v < 80000 ? new Date(Math.round((v - 25569) * 86_400_000)).toISOString().slice(0, 10) : null;
  const s = v.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/. ]([A-Za-z]{3})[a-z]*[-/. ,]+(\d{2,4})/.exec(s);
  if (m) return ymd(+m[3] < 100 ? 2000 + +m[3] : +m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s);
  if (!m) return null;
  const year = +m[3] < 100 ? 2000 + +m[3] : +m[3];
  return ymd(year, +m[2], +m[1]) ?? ymd(year, +m[1], +m[2]);
}

/** A money cell: "SAR 1,800.00", "1800", 1800. */
export function sheetNumber(v: string | number | null | undefined): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (!v) return null;
  const s = v.replace(/[,\s]|sar|sr|ر\.س|ريال/gi, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

const headerKey = (h: string) => h.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

/** Whole headers. */
const EXACT: Record<SheetField, string[]> = {
  ref: ['trip', 'job', 'ref', 'trip id', 'ref id', 'reference', 'uuid', 'departure id'],
  awb: ['shipment', 'tracking no', 'tracking number'],
  date: ['date', 'day', 'planned start', 'start date', 'loading', 'departure'],
  plate: ['vehicle', 'truck', 'vehicle no', 'truck no', 'vehicle number', 'truck number', 'vehcile no', 'vehcile number', 'vehcile'],
  vehicle: ['size', 'truck size', 'vehicle size', 'body type', 'tonnage', 'capacity'],
  from: ['from', 'start', 'start point', 'loading point', 'starting point', 'from city'],
  to: ['to', 'end', 'end point', 'unloading point', 'to city', 'offloading point'],
  description: ['details', 'particulars', 'item', 'service', 'route', 'lane'],
  qty: ['qty', 'quantity', 'no of trips', 'trips'],
  amount: ['amount', 'price', 'rate', 'unit price', 'charge', 'charges', 'rental charges', 'freight', 'cost', 'trip rate'],
  charges: ['surcharges', 'waiting', 'additional stops', 'waiting charges', 'waiting labor charges', 'other charges'],
  total: ['total', 'net total', 'sub total', 'subtotal', 'line total', 'net amount'],
};
/** Every word of one of these anywhere in the header. */
const WORDS: Record<SheetField, string[]> = {
  ref: ['trip no', 'trip number', 'job no', 'job number', 'ref no', 'reference no', 'reference number', 'uuid number'],
  awb: ['awb', 'waybill', 'shipment no', 'shipment number', 'consignment no'],
  date: ['trip date', 'loading date', 'pickup date', 'delivery date'],
  plate: ['plate'],
  vehicle: ['vehicle type', 'truck type', 'vehcile type', 'vechicle type'],
  from: ['origin', 'pickup'],
  to: ['destination', 'dropoff', 'drop off', 'delivery city'],
  description: ['description'],
  qty: ['quantity'],
  amount: ['billing amount', 'trip price', 'freight charges', 'rate sar', 'price sar', 'amount sar'],
  charges: ['extra charges', 'additional charges'],
  total: ['total amount', 'total charges', 'total sar'],
};

/** Which field a header names, and how surely (2 = the whole header). VAT columns are never a price. */
export function headerField(header: string): { field: SheetField; score: number } | null {
  const raw = header.toLowerCase();
  const key = headerKey(header);
  if (/\b(vat|tax)\b/.test(raw)) {
    // "Amount excluding VAT" is the price; "VAT 15%", "Total incl. VAT" are not
    if (!/excl|before|without/.test(raw)) return null;
    return { field: /total/.test(raw) ? 'total' : 'amount', score: 2 };
  }
  if (!key || /payout|driver|due|status/.test(key)) return null;
  for (const f of SHEET_FIELDS) if (EXACT[f.key].includes(key)) return { field: f.key, score: 2 };
  const words = new Set(key.split(' '));
  for (const f of SHEET_FIELDS) if (WORDS[f.key].some((a) => a.split(' ').every((w) => words.has(w)))) return { field: f.key, score: 1 };
  return null;
}

function columnsOf(headers: string[]): SheetColumns {
  const out: SheetColumns = {};
  const score: Partial<Record<SheetField, number>> = {};
  headers.forEach((h, i) => {
    const hit = headerField(h);
    if (hit && hit.score > (score[hit.field] ?? 0)) {
      out[hit.field] = i;
      score[hit.field] = hit.score;
    }
  });
  return out;
}

const identifies = (c: SheetColumns) => c.ref !== undefined || c.awb !== undefined || c.description !== undefined || c.from !== undefined || (c.date !== undefined && c.plate !== undefined);
const priced = (c: SheetColumns) => c.amount !== undefined || c.total !== undefined;

/* ───────── The customer's saved Excel format ───────── */

/** The parts of a saved format (Customer → Excel trip sheets) that reading a sheet back needs. */
export interface SavedFormat { name: string; customerId: string | null; source: string; layout: TemplateLayout }

const FORMAT_FIELD: Partial<Record<string, SheetField>> = {
  ref_id: 'ref', awb_number: 'awb', date: 'date', vehicle_plate: 'plate', vehicle_type: 'vehicle', vehicle_size: 'vehicle',
  origin: 'from', destination: 'to', destination_local: 'to', billing_amount: 'amount', total_charges: 'charges', total_amount: 'total',
};
const titleKey = (h: string) => h.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * The saved format a sheet was made with: every one of the format's titles is on it. Its columns
 * then mean what we filled them with, so "Amount" is known to be with or without extra charges.
 * `customerId` is null when two customers share the layout.
 */
export function savedFormatOf(tab: SheetTab, formats: SavedFormat[], customerId: string): { format: SavedFormat; customerId: string | null; columns: SheetColumns } | null {
  const titles = tab.headers.map(titleKey);
  const hits = formats.filter((f) => {
    if (f.source !== 'trips' || (customerId && f.customerId && f.customerId !== customerId)) return false;
    const own = (f.layout?.columns ?? []).map((c) => titleKey(c.headerText)).filter(Boolean);
    return own.length >= 3 && own.every((h) => titles.includes(h));
  });
  if (!hits.length) return null;
  const format = hits.find((f) => f.customerId === customerId) ?? hits.sort((a, b) => b.layout.columns.length - a.layout.columns.length)[0];
  const owners = new Set(hits.map((f) => f.customerId));
  const columns: SheetColumns = { ...tab.columns };
  for (const c of format.layout.columns) {
    const field = c.source.kind === 'field' ? FORMAT_FIELD[c.source.key] : undefined;
    if (!field) continue;
    // Where it stands on this sheet: they may have added or moved a column
    const at = titles[c.colIndex - 1] === titleKey(c.headerText) ? c.colIndex - 1 : titles.indexOf(titleKey(c.headerText));
    (Object.keys(columns) as SheetField[]).forEach((k) => { if (columns[k] === at) delete columns[k]; });
    columns[field] = at;
  }
  return { format, customerId: owners.size === 1 ? format.customerId : null, columns };
}

/** Finds the header row: the one among the first 40 that names most fields. */
export function readTab(name: string, cells: (string | number | null)[][]): SheetTab | null {
  let best: SheetTab | null = null;
  let bestScore = 0;
  cells.slice(0, 40).forEach((r, i) => {
    const headers = Array.from(r ?? [], (c) => (typeof c === 'string' ? c.trim() : ''));
    const columns = columnsOf(headers);
    const n = Object.keys(columns).length + (identifies(columns) ? 1 : 0) + (priced(columns) ? 1 : 0);
    if (Object.keys(columns).length >= 2 && n > bestScore) {
      best = { name, headers, headerRow: i, cells, columns };
      bestScore = n;
    }
  });
  return best;
}

/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
function cellValue(v: any): string | number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((t: { text: string }) => t.text).join('').trim() || null;
    if ('result' in v) return cellValue(v.result);
    if ('text' in v) return cellValue(v.text);
    return null;
  }
  return String(v).trim() || null;
}

/** The tabs of an .xlsx that look like a list of trips or charges, the longest first. */
export async function readInvoiceSheet(file: File): Promise<SheetTab[]> {
  if (/\.(xls|csv|ods)$/i.test(file.name)) throw new Error('Open this file in Excel, save it as .xlsx, then choose it again.');
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Choose an Excel file (.xlsx).');
  const Excel = (await import('exceljs')).default;
  const wb: ExcelJS.Workbook = new Excel.Workbook();
  try {
    await wb.xlsx.load(await file.arrayBuffer());
  } catch {
    throw new Error('This file could not be opened. If it has a password, remove it and save the file again.');
  }
  const tabs: SheetTab[] = [];
  wb.eachSheet((ws) => {
    const cells: (string | number | null)[][] = [];
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const out: (string | number | null)[] = [];
      row.eachCell({ includeEmpty: false }, (cell, c) => {
        // A merged title repeats its text in every cell it covers: keep the first
        if (!cell.isMerged || cell.master === cell) out[c - 1] = cellValue(cell.value);
      });
      cells[n - 1] = Array.from(out, (v) => v ?? null);
    });
    const tab = readTab(ws.name, Array.from(cells, (r) => r ?? []));
    if (tab) tabs.push(tab);
  });
  if (!tabs.length) throw new Error('No column titles were found. The sheet needs a row of titles, such as Trip No., AWB, Date and Amount.');
  return tabs.sort((a, b) => linesOf(b, b.columns).lines.length - linesOf(a, a.columns).lines.length);
}

const TOTAL_ROW = /^\s*(grand\s+|sub\s*-?)?total\b|المجموع|الإجمالي/i;

/** The sheet's rows. Totals, repeated titles and rows that say nothing are left out and counted. */
export function linesOf(tab: SheetTab, columns: SheetColumns): { lines: SheetLine[]; skipped: number } {
  const lines: SheetLine[] = [];
  let skipped = 0;
  for (let i = tab.headerRow + 1; i < tab.cells.length; i++) {
    const r = tab.cells[i] ?? [];
    if (!r.some((c) => c !== null && c !== '')) continue;
    const at = (f: SheetField) => (columns[f] === undefined ? null : r[columns[f] as number] ?? null);
    const str = (f: SheetField) => { const v = at(f); return v === null ? null : String(v).trim() || null; };
    const price = sheetNumber(at('amount'));
    const total = sheetNumber(at('total'));
    const qty = sheetNumber(at('qty'));
    const date = sheetDate(at('date'));
    const ref = str('ref'), awb = str('awb'), plate = str('plate');
    const route = [str('from'), str('to')].filter(Boolean).join(' TO ');
    const what = str('description') ?? [str('vehicle'), route].filter(Boolean).join(' ');
    const isTotal = !awb && r.some((c) => typeof c === 'string' && TOTAL_ROW.test(c)) && !date;
    const says = ref || awb || what || (date && plate);
    const amount = price ?? total;
    if (isTotal || !says || (amount === null && !ref && !awb && !(date && plate))) { skipped++; continue; }
    const units = qty && qty > 0 ? qty : 1;
    lines.push({
      row: i + 1, ref, awb, date, plate,
      description: what,
      qty: units,
      // A total is for the whole row; the invoice line needs the price of one
      amount: price ?? (total === null ? null : Math.round((total / units) * 100) / 100),
      amount_is_total: price === null && total !== null,
      charges: sheetNumber(at('charges')),
    });
  }
  return { lines, skipped };
}

export const matchRows = (lines: SheetLine[]): SheetMatchRow[] =>
  lines.map(({ row, ref, awb, date, plate, amount, amount_is_total }) => ({
    row, ref: ref?.slice(0, 200) ?? null, awb: awb?.slice(0, 200) ?? null, date, plate: plate?.slice(0, 200) ?? null, amount, amount_is_total,
  }));

/* ───────── Planning ───────── */

/** Bills as a trip · as a typed line · needs an answer first · can't be billed. */
export type PlanKind = 'trip' | 'typed' | 'ask' | 'blocked';

export interface PlanRow {
  line: SheetLine;
  match: SheetMatch;
  kind: PlanKind;
  trip: SheetTrip | null;
  /** The two prices differ (or the trip has none), and the operator must say which is right. */
  priceAsk: boolean;
  sheetPrice: number | null;
  /** What this row adds before VAT, extra charges included; null while a question is open. */
  adds: number | null;
  included: boolean;
  reason: string;
  /** The sheet's extra charges are not the trip's. */
  chargesNote: string | null;
}

export interface SheetAnswers {
  /** Rows left out. */
  off: Set<number>;
  /** Which trip, for rows several fit. */
  trips: Record<number, string>;
  /** Which price, for rows where they differ. */
  prices: Record<number, 'sheet' | 'trip'>;
}
export const noAnswers = (): SheetAnswers => ({ off: new Set(), trips: {}, prices: {} });

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const STATUS_WORDS: Record<string, string> = { InTransit: 'on the road', Scheduled: 'not started', Loading: 'loading', Delayed: 'delayed', Cancelled: 'cancelled' };

/** The text of a line typed from the sheet: what, when, AWB (a typed line has no trip to print them from). */
export function typedDescription(l: SheetLine): string {
  const day = l.date ? l.date.split('-').reverse().join('-') : null;
  const what = l.description || 'Transport';
  return [what, day, l.awb ? `AWB ${l.awb}` : l.ref ? `Ref ${l.ref}` : null].filter(Boolean).join(' · ');
}

export function planSheet(lines: SheetLine[], matches: SheetMatch[], answers: SheetAnswers): PlanRow[] {
  const byRow = new Map(matches.map((m) => [m.row, m]));
  const taken = new Map<string, number>();
  matches.forEach((m) => { if (m.trip && m.status !== 'repeated') taken.set(m.trip.id, m.row); });
  const planRow = (line: SheetLine, match: SheetMatch): PlanRow => {
    let { status, trip, sheet_price: sheetPrice } = match;
    let firstRow = match.first_row;
    if (status === 'choose' && answers.trips[line.row]) {
      trip = match.options.find((o) => o.id === answers.trips[line.row]) ?? null;
      if (trip) {
        sheetPrice = line.amount !== null && line.amount > 0 ? round2(line.amount_is_total ? line.amount - trip.charges : line.amount) : null;
        const other = taken.get(trip.id);
        if (other !== undefined) { status = 'repeated'; firstRow = other; }
        else {
          taken.set(trip.id, line.row);
          status = trip.invoiced_on ? 'invoiced' : trip.draft_on ? 'on_draft' : trip.status !== 'Completed' ? 'not_completed'
            : sheetPrice !== null && sheetPrice > 0 && Math.abs(sheetPrice - trip.billing) >= 0.005 ? 'price' : trip.billing <= 0 ? 'no_price' : 'ready';
        }
      }
    }
    const base = { line, match, trip, sheetPrice, priceAsk: false, chargesNote: null as string | null };
    const off = answers.off.has(line.row);
    const blocked = (reason: string): PlanRow => ({ ...base, kind: 'blocked', adds: null, included: false, reason });
    switch (status) {
      case 'invoiced': return blocked(`Already on ${trip?.invoiced_on ?? 'an invoice'}`);
      case 'on_draft': return blocked(`On another draft, ${trip?.draft_on ?? ''}`.trim());
      case 'not_completed': return blocked(`Trip is ${STATUS_WORDS[trip?.status ?? ''] ?? 'not completed'}`);
      case 'no_price': return blocked('No price on the trip or the sheet');
      case 'other_customer': return blocked('Another customer’s trip');
      case 'repeated': return blocked(`Same trip as row ${firstRow}`);
      case 'choose': return { ...base, kind: 'ask', adds: null, included: !off, reason: 'Which trip is it?' };
      case 'not_found': {
        if (!(line.amount !== null && line.amount > 0)) return blocked('Not found, and no price on the sheet');
        return { ...base, kind: 'typed', adds: off ? null : round2(line.amount * line.qty), included: !off, reason: 'No trip found: added as typed' };
      }
      default: {
        const t = trip as SheetTrip;
        const priceAsk = status === 'price';
        // A trip without a price can only take the sheet's
        const answer = priceAsk ? (t.billing <= 0 ? 'sheet' : answers.prices[line.row]) : 'trip';
        const price = answer === 'sheet' ? sheetPrice : answer === 'trip' ? t.billing : null;
        const chargesNote = line.charges !== null && Math.abs(line.charges - t.charges) >= 0.005 ? `Extra charges: sheet ${line.charges}, trip ${t.charges}` : null;
        return {
          ...base, chargesNote, priceAsk: priceAsk && t.billing > 0,
          kind: price === null ? 'ask' : 'trip',
          adds: off || price === null ? null : round2(price + t.charges),
          included: !off,
          reason: price === null ? 'Prices differ' : answer === 'sheet' ? 'Sheet price' : priceAsk ? 'Trip price kept' : 'Matches',
        };
      }
    }
  };
  return lines.flatMap((line) => {
    const match = byRow.get(line.row);
    return match ? [planRow(line, match)] : [];
  });
}

/** What the plan puts on the invoice. */
export interface SheetResult {
  customerId: string;
  trips: { id: string; ref: string | null; rate: number }[];
  typed: { description: string; quantity: number; rate: number }[];
  /** Trips on the invoice that the sheet does not have, to take off. */
  remove: string[];
}

export function sheetResult(plan: PlanRow[]): Pick<SheetResult, 'trips' | 'typed'> & { prices: { tripId: string; amount: number }[] } {
  const on = plan.filter((p) => p.included);
  const trips = on.filter((p) => p.kind === 'trip' && p.trip);
  return {
    trips: trips.map((p) => ({ id: p.trip!.id, ref: p.trip!.ref_id, rate: round2((p.adds ?? 0) - p.trip!.charges) })),
    typed: on.filter((p) => p.kind === 'typed').map((p) => ({ description: typedDescription(p.line), quantity: p.line.qty, rate: p.line.amount as number })),
    prices: trips.filter((p) => Math.abs(round2((p.adds ?? 0) - p.trip!.charges) - p.trip!.billing) >= 0.005).map((p) => ({ tripId: p.trip!.id, amount: round2((p.adds ?? 0) - p.trip!.charges) })),
  };
}
