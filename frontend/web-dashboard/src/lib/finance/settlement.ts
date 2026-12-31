import type { Invoice } from '@mercon/shared-types';
import { dueOn, toDateOnly, type AgeingDocument } from './ageing';

/**
 * Recording a customer's payment: which invoices are on it, and the checks on its amounts.
 * From an invoice the payment is for that invoice only; others are added by hand.
 */

const cents = (n: number) => Math.round(n * 100) / 100;

/** The clicked invoice in the shape the payment sheet works with, so it shows without waiting for the open-invoice list. */
export function invoiceDocument(inv: Invoice, today: string): AgeingDocument {
  const doc_date = toDateOnly(inv.invoice_date);
  const due_date = inv.due_date ? toDateOnly(inv.due_date) : null;
  const late = Math.round((Date.parse(today) - Date.parse(dueOn({ doc_date, due_date }))) / 86400000);
  const days_overdue = Math.max(0, late);
  return {
    id: inv.id,
    ref_id: inv.ref_id ?? null,
    doc_date,
    due_date,
    days_overdue,
    balance: Number(inv.balance_due) || 0,
    bucket: days_overdue === 0 ? 'current' : days_overdue <= 30 ? '1-30' : days_overdue <= 60 ? '31-60' : days_overdue <= 90 ? '61-90' : '90+',
    party_id: inv.customerId,
    party_name: inv.customer?.name ?? 'Customer',
    invoice_total: Number(inv.total_amount) || 0,
    paid: Number(inv.paid_amount) || 0,
    credited: Number(inv.credited_amount) || 0,
    trips_from: inv.trips_from,
    trips_to: inv.trips_to,
    trip_count: inv.trip_count,
  };
}

/** What the listed invoices take together. */
export const appliedTotal = (docs: Pick<AgeingDocument, 'id'>[], amounts: ReadonlyMap<string, number>) =>
  cents(docs.reduce((s, d) => s + (amounts.get(d.id) ?? 0), 0));

/** An invoice given more than it still owes. */
export const isOverBalance = (doc: Pick<AgeingDocument, 'id' | 'balance'>, amounts: ReadonlyMap<string, number>) =>
  (amounts.get(doc.id) ?? 0) - doc.balance > 0.005;
