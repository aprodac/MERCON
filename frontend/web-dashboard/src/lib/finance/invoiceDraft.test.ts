import { describe, expect, it } from 'vitest';
import type { Invoice } from '@mercon/shared-types';
import { billedChargeIds, buildInvoicePayload, chargeQuantityRate, daysBetween, draftIssues, draftTotals, layoutTotals, lineFigures, linesFromInvoice, mergeSheetLines, newManualLine, syncTripRates, withChargeLines, type DraftHeader, type DraftLine } from './invoiceDraft';

const trip = (id: string, rate: number, extra: Partial<DraftLine> = {}): DraftLine => ({ key: id, kind: 'trip', tripId: id, description: `Trip ${id}`, quantity: 1, rate, discount_pct: 0, tax_rate: null, ...extra });
const manual = (description: string, quantity: number, rate: number, extra: Partial<DraftLine> = {}): DraftLine => ({ ...newManualLine(description, rate), quantity, ...extra });
const header: DraftHeader = { customerId: 'c1', invoiceDate: '2026-09-29', dueDate: '2026-10-29', taxRate: 15, notes: ' Thanks ', terms: '' };

describe('lineFigures', () => {
  it('matches the server: discount on quantity × rate, VAT on the net, 2-decimal rounding', () => {
    expect(lineFigures({ quantity: 3, rate: 333.33, discount_pct: 10, tax_rate: null }, 15)).toEqual({ gross: 999.99, discount: 100, amount: 899.99, tax_rate: 15, tax_amount: 135, total: 1034.99 });
    // A line's own rate wins over the default; quantity 0 counts as 1
    expect(lineFigures({ quantity: 0, rate: 100, discount_pct: 0, tax_rate: 0 }, 15)).toMatchObject({ amount: 100, tax_amount: 0 });
  });
});

describe('a customer sheet on the invoice', () => {
  const sheet = { trips: [{ id: 'a', ref: 'TRP-A', rate: 900 }, { id: 'b', ref: 'TRP-B', rate: 500 }], typed: [{ description: 'Waiting', quantity: 1, rate: 80 }, { description: 'Waiting', quantity: 1, rate: 90 }], remove: ['c'] };
  it('importing a corrected sheet again updates lines instead of adding them twice', () => {
    const once = mergeSheetLines([trip('a', 1000), trip('c', 1)], sheet);
    expect(once.map((l) => [l.tripId ?? l.description, l.rate])).toEqual([['a', 900], ['b', 500], ['Waiting', 80], ['Waiting', 90]]);
    const again = mergeSheetLines(once, { ...sheet, typed: [{ description: 'Waiting', quantity: 1, rate: 85 }, sheet.typed[1]] });
    expect(again.map((l) => l.rate)).toEqual([900, 500, 85, 90]);
  });
  it('trip lines follow the trip’s price; no change keeps the same array', () => {
    const lines = [trip('a', 1000), manual('x', 1, 5)];
    expect(syncTripRates(lines, () => 950)[0].rate).toBe(950);
    expect(syncTripRates(lines, () => 1000)).toBe(lines);
    expect(syncTripRates(lines, () => 0)).toBe(lines);
  });
});

describe('draftTotals', () => {
  it('sums the lines and splits VAT by rate', () => {
    const t = draftTotals([trip('a', 1000), trip('b', 500, { tax_rate: 0 }), manual('Waiting', 2, 100, { discount_pct: 50 })], 15);
    expect(t).toMatchObject({ gross: 1700, discount: 100, subtotal: 1600, tax: 165, total: 1765, tripCount: 2, manualCount: 1 });
    expect(t.vat).toEqual([
      { rate: 15, taxable: 1100, tax: 165 },
      { rate: 0, taxable: 500, tax: 0 },
    ]);
  });
});

describe('buildInvoicePayload', () => {
  it('sends trips by id with only their overrides, drops blank charges and trims text', () => {
    const p = buildInvoicePayload(header, [trip('a', 1000), trip('b', 500, { tax_rate: 0, discount_pct: 5 }), manual('Detention', 1, 200), manual('  ', 1, 50)]);
    expect(p.tripIds).toEqual(['a', 'b']);
    expect(p.tripOptions).toEqual({ b: { tax_rate: 0, discount_pct: 5 } });
    expect(p.lines).toEqual([{ description: 'Detention', quantity: 1, rate: 200, amount: 200, discount_pct: 0 }]);
    expect(p).toMatchObject({ customerId: 'c1', tax_rate: 15, due_date: '2026-10-29', notes: 'Thanks', terms: null });
  });

  it('omits tripOptions when no trip overrides anything', () => {
    expect(buildInvoicePayload(header, [trip('a', 1)]).tripOptions).toBeUndefined();
  });
});

describe('draftIssues', () => {
  it('blocks saving without a customer, lines or a sane due date', () => {
    const msgs = draftIssues({ ...header, customerId: '', dueDate: '2026-09-01' }, []).filter((i) => i.level === 'error').map((i) => i.message);
    expect(msgs).toEqual(['Choose a customer.', 'Add at least one trip or charge.', 'The due date is before the invoice date.']);
  });

  it('warns about zero lines, unnamed charges and a missing due date', () => {
    const w = draftIssues({ ...header, dueDate: '' }, [trip('a', 0), manual('', 1, 10)]).map((i) => i.level);
    expect(w).toEqual(['warning', 'warning', 'warning']);
    expect(draftIssues(header, [trip('a', 10)])).toEqual([]);
  });
});

describe('linesFromInvoice', () => {
  it('keeps overrides and lets lines at the invoice rate follow the default', () => {
    const inv = {
      tax_rate: '15',
      lines: [
        { id: 'l1', tripId: 't1', description: 'Trip', quantity: 1, rate: '1000', discount_pct: '10', tax_rate: '15' },
        { id: 'l2', tripId: null, description: 'Extra', quantity: 2, rate: '50', discount_pct: '0', tax_rate: '0' },
      ],
    } as unknown as Invoice;
    expect(linesFromInvoice(inv)).toMatchObject([
      { key: 't1', kind: 'trip', tripId: 't1', rate: 1000, discount_pct: 10, tax_rate: null },
      { kind: 'manual', description: 'Extra', quantity: 2, rate: 50, tax_rate: 0 },
    ]);
  });
});

it('daysBetween counts calendar days', () => {
  expect(daysBetween('2026-09-29', '2026-10-29')).toBe(30);
  expect(daysBetween('', '2026-10-29')).toBeNull();
});

describe('trip extra charges', () => {
  const charges: Record<string, { id: string; charge_type: string; unit: string | null; quantity: number; rate: number; amount: number }[]> = {
    a: [
      { id: 'c1', charge_type: 'Waiting / Labor', unit: 'per hour', quantity: 3, rate: 50, amount: 150 },
      { id: 'c2', charge_type: 'Additional Stop', unit: null, quantity: 2, rate: 100, amount: 180 },
    ],
  };
  const chargesOf = (id: string) => charges[id];

  it('adds each charge under its trip, ticked, and only once', () => {
    const lines = withChargeLines([trip('a', 1000), manual('Detention', 1, 200)], chargesOf, () => true);
    expect(lines.map((l) => l.key)).toEqual(['a', 'charge-c1', 'charge-c2', lines[3].key]);
    expect(lines[1]).toMatchObject({ kind: 'charge', tripId: 'a', chargeId: 'c1', included: true, description: 'Waiting / Labor (per hour)', quantity: 3, rate: 50 });
    // An overridden amount (2 × 100 ≠ 180) is billed as one unit at the amount
    expect(lines[2]).toMatchObject({ quantity: 1, rate: 180 });
    expect(withChargeLines(lines, chargesOf, () => true)).toBe(lines);
  });

  it('bills ticked charges at the trip VAT rate, and tells the server which are left off', () => {
    const lines = withChargeLines([trip('a', 1000, { tax_rate: 0 })], chargesOf, (_t, c) => c !== 'c2');
    const t = draftTotals(lines, 15);
    expect(t).toMatchObject({ subtotal: 1150, tax: 0, total: 1150, tripCount: 1, manualCount: 0 });
    const p = buildInvoicePayload(header, lines);
    expect(p.tripIds).toEqual(['a']);
    expect(p.tripOptions).toEqual({ a: { tax_rate: 0, exclude_charges: ['c2'] } });
    expect(p.lines).toEqual([]);
  });

  it('a charge with no trip line on the invoice is not billed', () => {
    const orphan: DraftLine = { key: 'charge-c1', kind: 'charge', tripId: 'a', chargeId: 'c1', included: true, description: 'x', quantity: 1, rate: 150, discount_pct: 0, tax_rate: null };
    expect(draftTotals([orphan], 15).total).toBe(0);
  });

  it('a saved draft keeps its trip line and remembers which charges it billed', () => {
    const inv = {
      tax_rate: 15,
      lines: [
        { id: 'l1', tripId: 'a', tripChargeId: null, description: 'Trip a', quantity: 1, rate: 1000, amount: 1000, tax_rate: 15 },
        { id: 'l2', tripId: 'a', tripChargeId: 'c1', description: 'Waiting', quantity: 3, rate: 50, amount: 150, tax_rate: 15 },
      ],
    } as unknown as Invoice;
    const lines = linesFromInvoice(inv);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ kind: 'trip', tripId: 'a' });
    expect([...billedChargeIds(inv)]).toEqual(['c1']);
  });

  it('chargeQuantityRate keeps quantity × rate only when it gives the amount', () => {
    expect(chargeQuantityRate({ quantity: 3, rate: 50, amount: 150 })).toEqual({ quantity: 3, rate: 50 });
    expect(chargeQuantityRate({ quantity: 0, rate: 50, amount: 75 })).toEqual({ quantity: 1, rate: 75 });
  });
});

describe('layoutTotals', () => {
  it('the monthly price replaces the trips’ own prices; charges and typed lines are added', () => {
    const lines: DraftLine[] = [trip('a', 731.67), { ...trip('c', 0), key: 'charge-x', kind: 'charge', tripId: 'a', chargeId: 'x', rate: 100, included: true }, manual('Fuel', 1, 200)];
    const t = layoutTotals(lines, 15, { gross: 21950, subtotal: 21950, tax_amount: 3292.5, total: 25242.5, vat: [{ rate: 15, taxable: 21950, tax: 3292.5 }] });
    expect(t).toMatchObject({ gross: 22250, discount: 0, subtotal: 22250, tax: 3337.5, total: 25587.5, tripCount: 1, manualCount: 1 });
    expect(t.vat).toEqual([{ rate: 15, taxable: 22250, tax: 3337.5 }]);
  });
});
