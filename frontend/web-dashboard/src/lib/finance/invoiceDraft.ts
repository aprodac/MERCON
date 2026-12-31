/**
 * Draft invoice editor model: lines (trips and manual charges), their amounts, the invoice totals
 * and the payload the API expects. The arithmetic mirrors the server's `invoiceMath.ts` so the
 * figures on screen are the ones that get stored.
 */
import type { Invoice } from '@mercon/shared-types';
import type { CreateInvoiceDTO, InvoiceLayout } from '@/services/financeService';

export interface DraftLine {
  /** Stable React key; the trip id for trip lines, `charge-<id>` for extra-charge lines. */
  key: string;
  /** `charge`: one of a trip's extra charges (waiting, labour, extra stop…), shown under the trip. */
  kind: 'trip' | 'manual' | 'charge';
  tripId?: string;
  /** Charge lines: the TripCharge billed. */
  chargeId?: string;
  /** Charge lines: false when the charge is left off this invoice. */
  included?: boolean;
  /** A job order's equipment / manpower work this line bills; kept so it isn't billed twice. */
  jobOrderWorkId?: string;
  description: string;
  quantity: number;
  rate: number;
  /** Percent, 0–100. */
  discount_pct: number;
  /** Percent; null follows the invoice's default VAT rate. */
  tax_rate: number | null;
}

export interface LineFigures {
  gross: number;
  discount: number;
  /** Net of discount, before VAT. */
  amount: number;
  tax_rate: number;
  tax_amount: number;
  total: number;
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const clampPct = (n: number | null | undefined) => Math.min(100, Math.max(0, Number(n) || 0));

/** Same rules as the server: quantity defaults to 1, rate × quantity less discount, VAT on the net. */
export function lineFigures(line: Pick<DraftLine, 'quantity' | 'rate' | 'discount_pct' | 'tax_rate'>, defaultTaxRate: number): LineFigures {
  const quantity = Number(line.quantity) > 0 ? Number(line.quantity) : 1;
  const rate = Number(line.rate) || 0;
  const discountPct = clampPct(line.discount_pct);
  const taxRate = clampPct(line.tax_rate ?? defaultTaxRate);
  const gross = round2(quantity * rate);
  const amount = round2(quantity * rate * (1 - discountPct / 100));
  const taxAmount = round2((amount * taxRate) / 100);
  return { gross, discount: round2(gross - amount), amount, tax_rate: taxRate, tax_amount: taxAmount, total: round2(amount + taxAmount) };
}

export interface DraftTotals {
  gross: number;
  discount: number;
  subtotal: number;
  tax: number;
  total: number;
  /** VAT per rate, highest first: [{ rate: 15, taxable: 1000, tax: 150 }]. */
  vat: { rate: number; taxable: number; tax: number }[];
  tripCount: number;
  manualCount: number;
}

/**
 * The lines that get billed, as the server builds them: charges left off are dropped, and a
 * charge takes its trip's VAT rate (no discount: that is on the freight).
 */
export function billedLines(lines: DraftLine[]): DraftLine[] {
  const tripVat = new Map(lines.filter((l) => l.kind === 'trip' && l.tripId).map((l) => [l.tripId as string, l.tax_rate]));
  return lines
    .filter((l) => l.kind !== 'charge' || (l.included !== false && Boolean(l.tripId) && tripVat.has(l.tripId as string)))
    .map((l) => (l.kind === 'charge' ? { ...l, discount_pct: 0, tax_rate: tripVat.get(l.tripId as string) ?? null } : l));
}

export function draftTotals(allLines: DraftLine[], defaultTaxRate: number): DraftTotals {
  const byRate = new Map<number, { rate: number; taxable: number; tax: number }>();
  const t: DraftTotals = { gross: 0, discount: 0, subtotal: 0, tax: 0, total: 0, vat: [], tripCount: 0, manualCount: 0 };
  billedLines(allLines).forEach((l) => {
    const f = lineFigures(l, defaultTaxRate);
    t.gross += f.gross;
    t.discount += f.discount;
    t.subtotal += f.amount;
    t.tax += f.tax_amount;
    if (l.kind === 'trip') t.tripCount += 1;
    else if (l.kind === 'manual') t.manualCount += 1;
    const row = byRate.get(f.tax_rate) ?? { rate: f.tax_rate, taxable: 0, tax: 0 };
    row.taxable = round2(row.taxable + f.amount);
    row.tax = round2(row.tax + f.tax_amount);
    byRate.set(f.tax_rate, row);
  });
  t.gross = round2(t.gross);
  t.discount = round2(t.discount);
  t.subtotal = round2(t.subtotal);
  t.tax = round2(t.tax);
  t.total = round2(t.subtotal + t.tax);
  t.vat = [...byRate.values()].sort((a, b) => b.rate - a.rate);
  return t;
}

/** Billed lines that are not a trip's own price: extra charges and typed lines. */
export const otherLines = (lines: DraftLine[]): DraftLine[] => billedLines(lines).filter((l) => l.kind === 'charge' || keptManual(l));

/** Totals with the trips priced as they print (monthly price, VAT per row), plus every other line. */
export function layoutTotals(lines: DraftLine[], defaultTaxRate: number, layout: InvoiceLayout['totals']): DraftTotals {
  const plain = draftTotals(lines, defaultTaxRate);
  const rest = draftTotals(otherLines(lines).map((l) => ({ ...l, kind: 'manual' as const })), defaultTaxRate);
  const vat = new Map(rest.vat.map((v) => [v.rate, { ...v }]));
  layout.vat.forEach((v) => {
    const had = vat.get(v.rate) ?? { rate: v.rate, taxable: 0, tax: 0 };
    vat.set(v.rate, { rate: v.rate, taxable: round2(had.taxable + v.taxable), tax: round2(had.tax + v.tax) });
  });
  const subtotal = round2(rest.subtotal + layout.subtotal);
  const tax = round2(rest.tax + layout.tax_amount);
  const gross = round2(rest.gross + layout.gross);
  return { gross, discount: round2(gross - subtotal), subtotal, tax, total: round2(subtotal + tax), vat: [...vat.values()].sort((a, b) => b.rate - a.rate), tripCount: plain.tripCount, manualCount: plain.manualCount };
}

export interface DraftHeader {
  customerId: string;
  invoiceDate: string;
  dueDate: string;
  taxRate: number;
  notes: string;
  terms: string;
}

/** Manual lines need a description; blank ones are dropped rather than rejected. */
const keptManual = (l: DraftLine) => l.kind === 'manual' && l.description.trim() !== '';

export function buildInvoicePayload(header: DraftHeader, lines: DraftLine[]): CreateInvoiceDTO {
  const trips = lines.filter((l) => l.kind === 'trip' && l.tripId);
  const tripOptions: NonNullable<CreateInvoiceDTO['tripOptions']> = {};
  trips.forEach((l) => {
    const o: { tax_rate?: number; discount_pct?: number; exclude_charges?: string[] } = {};
    if (l.tax_rate !== null) o.tax_rate = clampPct(l.tax_rate);
    if (l.discount_pct > 0) o.discount_pct = clampPct(l.discount_pct);
    // The server bills every extra charge of the trip unless it is listed here
    const leftOff = lines
      .filter((c) => c.kind === 'charge' && c.tripId === l.tripId && c.included === false && c.chargeId)
      .map((c) => c.chargeId as string);
    if (leftOff.length > 0) o.exclude_charges = leftOff;
    if (Object.keys(o).length > 0) tripOptions[l.tripId as string] = o;
  });
  return {
    customerId: header.customerId,
    invoice_date: header.invoiceDate,
    due_date: header.dueDate || null,
    tax_rate: clampPct(header.taxRate),
    tripIds: trips.map((l) => l.tripId as string),
    tripOptions: Object.keys(tripOptions).length > 0 ? tripOptions : undefined,
    lines: lines.filter(keptManual).map((l) => {
      const f = lineFigures(l, header.taxRate);
      return {
        ...(l.jobOrderWorkId ? { jobOrderWorkId: l.jobOrderWorkId } : {}),
        description: l.description.trim(),
        quantity: Number(l.quantity) > 0 ? Number(l.quantity) : 1,
        rate: Number(l.rate) || 0,
        amount: f.amount,
        discount_pct: clampPct(l.discount_pct),
        ...(l.tax_rate !== null ? { tax_rate: clampPct(l.tax_rate) } : {}),
      };
    }),
    notes: header.notes.trim() || null,
    terms: header.terms.trim() || null,
  };
}

export type IssueLevel = 'error' | 'warning';
export interface DraftIssue {
  level: IssueLevel;
  message: string;
}

/** What stops the draft being saved (errors) or is worth a second look (warnings). */
export function draftIssues(header: DraftHeader, lines: DraftLine[]): DraftIssue[] {
  const out: DraftIssue[] = [];
  if (!header.customerId) out.push({ level: 'error', message: 'Choose a customer.' });
  if (!header.invoiceDate) out.push({ level: 'error', message: 'Set the invoice date.' });
  const billable = lines.filter((l) => l.kind === 'trip' || keptManual(l));
  if (billable.length === 0) out.push({ level: 'error', message: 'Add at least one trip or charge.' });
  if (header.dueDate && header.invoiceDate && header.dueDate < header.invoiceDate) out.push({ level: 'error', message: 'The due date is before the invoice date.' });
  const blank = lines.filter((l) => l.kind === 'manual' && !l.description.trim() && Number(l.rate) > 0).length;
  if (blank > 0) out.push({ level: 'warning', message: `${blank} charge ${blank === 1 ? 'line has' : 'lines have'} no description and won't be saved.` });
  const zero = lines.filter((l) => (l.kind === 'trip' || keptManual(l)) && lineFigures(l, header.taxRate).amount < 0.005).length;
  if (zero > 0) out.push({ level: 'warning', message: `${zero} ${zero === 1 ? 'line is' : 'lines are'} 0.00.` });
  if (!header.dueDate) out.push({ level: 'warning', message: 'No due date: the invoice will never show as overdue.' });
  return out;
}

/**
 * Lines of a saved draft, for editing it. Extra-charge lines are left out here: they are rebuilt
 * from the trips' charges (`withChargeLines`), ticked when the draft billed them.
 */
export function linesFromInvoice(inv: Invoice): DraftLine[] {
  const invoiceRate = Number(inv.tax_rate) || 0;
  const seenTrips = new Set<string>();
  const own = (inv.lines ?? []).filter((l) => {
    if (l.tripChargeId) return false;
    if (!l.tripId) return true;
    // A trip has one line of its own; another line on it was a charge whose record is gone
    if (seenTrips.has(l.tripId)) return false;
    seenTrips.add(l.tripId);
    return true;
  });
  return own.map((l, i) => {
    const lineRate = l.tax_rate !== undefined && l.tax_rate !== null ? Number(l.tax_rate) : null;
    return {
      key: l.tripId ?? `saved-${l.id ?? i}`,
      kind: l.tripId ? 'trip' : 'manual',
      tripId: l.tripId ?? undefined,
      jobOrderWorkId: (l as { jobOrderWorkId?: string | null }).jobOrderWorkId ?? undefined,
      description: l.description,
      quantity: Number(l.quantity) || 1,
      rate: Number(l.rate) || 0,
      discount_pct: Number(l.discount_pct) || 0,
      // A line at the invoice's rate keeps following it
      tax_rate: lineRate === null || Math.abs(lineRate - invoiceRate) < 0.005 ? null : lineRate,
    };
  });
}

/** Charge ids a saved draft bills, so editing it shows them ticked and the others left off. */
export const billedChargeIds = (inv: Invoice): Set<string> =>
  new Set((inv.lines ?? []).map((l) => l.tripChargeId).filter((id): id is string => Boolean(id)));

export interface ChargeSource {
  id: string;
  charge_type: string;
  unit?: string | null;
  quantity: number;
  rate: number;
  amount: number;
}

/** Same rule as the server: quantity × rate when that still gives the (possibly overridden) amount. */
export function chargeQuantityRate(c: Pick<ChargeSource, 'quantity' | 'rate' | 'amount'>): { quantity: number; rate: number } {
  if (c.quantity > 0 && Math.abs(round2(c.quantity * c.rate) - c.amount) < 0.005) return { quantity: c.quantity, rate: c.rate };
  return { quantity: 1, rate: c.amount };
}

/**
 * Adds a line for every extra charge of the trips on the invoice that has none yet, right after
 * its trip's line and that trip's other charges. `included` says whether a new one starts ticked.
 * Returns the same array when nothing was missing, so it can run in an effect.
 */
export function withChargeLines(
  lines: DraftLine[],
  chargesOf: (tripId: string) => ChargeSource[] | undefined,
  included: (tripId: string, chargeId: string) => boolean,
): DraftLine[] {
  const have = new Set(lines.filter((l) => l.kind === 'charge').map((l) => l.chargeId));
  let changed = false;
  const out: DraftLine[] = [];
  lines.forEach((l, i) => {
    out.push(l);
    if (l.kind !== 'trip' && l.kind !== 'charge') return;
    const next = lines[i + 1];
    if (next && next.kind === 'charge' && next.tripId === l.tripId) return;
    const tripId = l.tripId as string;
    (chargesOf(tripId) ?? [])
      .filter((c) => !have.has(c.id))
      .forEach((c) => {
        changed = true;
        have.add(c.id);
        out.push({
          key: `charge-${c.id}`,
          kind: 'charge',
          tripId,
          chargeId: c.id,
          included: included(tripId, c.id),
          description: `${c.charge_type || 'Extra charge'}${c.unit ? ` (${c.unit})` : ''}`,
          ...chargeQuantityRate(c),
          discount_pct: 0,
          tax_rate: null,
        });
      });
  });
  return changed ? out : lines;
}

/** Trip lines at the trips' current prices. Returns the same array when nothing changed (runs in an effect). */
export function syncTripRates(lines: DraftLine[], priceOf: (tripId: string) => number | undefined): DraftLine[] {
  let changed = false;
  const out = lines.map((l) => {
    const price = l.kind === 'trip' && l.tripId ? priceOf(l.tripId) : undefined;
    if (price === undefined || price <= 0 || Math.abs(price - l.rate) < 0.005) return l;
    changed = true;
    return { ...l, rate: price };
  });
  return changed ? out : lines;
}

/**
 * The lines of a customer's sheet put on the invoice. A trip already on it only takes the new
 * price, and a typed line with the same text is updated, so a corrected sheet can be imported again.
 */
export function mergeSheetLines(
  lines: DraftLine[],
  sheet: { trips: { id: string; ref: string | null; rate: number }[]; typed: { description: string; quantity: number; rate: number }[]; remove: string[] },
): DraftLine[] {
  const gone = new Set(sheet.remove);
  const rates = new Map(sheet.trips.map((t) => [t.id, t.rate]));
  // Two rows can read the same (two waiting charges on one day), so each line is reused once
  const left = [...sheet.typed];
  const kept = lines
    .filter((l) => !(l.tripId && gone.has(l.tripId)))
    .map((l) => {
      if (l.kind === 'trip' && l.tripId && rates.has(l.tripId)) return { ...l, rate: rates.get(l.tripId) as number };
      if (l.kind !== 'manual') return l;
      const i = left.findIndex((t) => t.description === l.description.trim());
      return i < 0 ? l : { ...l, ...left.splice(i, 1)[0] };
    });
  const have = new Set(kept.filter((l) => l.kind === 'trip').map((l) => l.tripId));
  return [
    ...kept,
    ...sheet.trips.filter((t) => !have.has(t.id)).map((t): DraftLine => ({ key: t.id, kind: 'trip', tripId: t.id, description: t.ref ?? 'Trip', quantity: 1, rate: t.rate, discount_pct: 0, tax_rate: null })),
    ...left.map((t) => ({ ...newManualLine(t.description, t.rate), quantity: t.quantity })),
  ];
}

let seq = 0;
export const newManualLine = (description = '', rate = 0): DraftLine => ({
  key: `manual-${Date.now().toString(36)}-${(seq += 1)}`,
  kind: 'manual',
  description,
  quantity: 1,
  rate,
  discount_pct: 0,
  tax_rate: null,
});

/** Days from one date-only string to another. */
export function daysBetween(from: string, to: string): number | null {
  if (!from || !to) return null;
  return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000);
}
