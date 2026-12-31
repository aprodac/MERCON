/** The bank fee on an expense's payment, as the form and the Mark as paid window work it out. */
import { transferFee, transferPricesFor, transferWaysFor, usualTransferWay, type TransferPrices, type TransferWay } from '@mercon/shared-types';

export type SavedPrices = Record<string, TransferPrices> | null | undefined;

export interface FeeChoice {
  way: TransferWay;
  /** For a number box: '' when there is no fee. */
  fee: string;
}

const asText = (n: number) => (n > 0 ? String(n) : '');

/** The price-list fee; null when this bank has no prices. */
export function usualFee(way: TransferWay | '', amount: number, accountId: string, saved: SavedPrices, currency: string): number | null {
  const prices = transferPricesFor(accountId, saved, currency);
  return prices && way ? transferFee(way, amount, prices) : null;
}

/** The way and fee to fill in, keeping the chosen way while the amount still allows it. */
export function suggestFee(amount: number, accountId: string, method: string, chosen: TransferWay | '', saved: SavedPrices, currency: string): FeeChoice {
  const way = chosen && transferWaysFor(amount).includes(chosen) ? chosen : usualTransferWay(amount, method);
  return { way, fee: asText(usualFee(way, amount, accountId, saved, currency) ?? 0) };
}

/** The fee inside a typed total. Negative (and so refused) when the total is under the amount. */
export function feeFromTotal(amount: number, total: string): string {
  if (total.trim() === '') return '';
  const fee = Math.round((Number(total) - amount) * 100) / 100;
  return Number.isFinite(fee) ? String(fee) : '';
}

export function feeProblem(fee: string): string | null {
  if (fee.trim() === '') return null;
  const n = Number(fee);
  if (!Number.isFinite(n)) return 'Enter the bank fee as a number.';
  return n < 0 ? 'The bank can’t have taken less than the amount.' : null;
}
