/**
 * The fee a bank takes for sending an expense's payment. It is kept apart from the expense's own
 * amount (Expense.bank_fee) and posts to the bank charges account.
 *
 * Prices are what the bank really takes, VAT on the fee included, so they can be copied from a
 * statement. An Admin sets them per bank account in Expenses → Ledger setup.
 */
export const TRANSFER_WAYS = ['same_bank', 'instant', 'next_day', 'same_day', 'branch_next_day', 'branch_same_day', 'other'] as const;
export type TransferWay = (typeof TRANSFER_WAYS)[number];

export const TRANSFER_WAY_LABEL: Record<TransferWay, string> = {
  same_bank: 'To the same bank',
  instant: 'Online, instant',
  next_day: 'Online, arrives next day',
  same_day: 'Online, arrives same day',
  branch_next_day: 'At the branch, next day',
  branch_same_day: 'At the branch, same day',
  other: 'Other (card, cheque, abroad)',
};

/** Instant (sarie) transfers go up to this amount; the lower price goes up to the small limit. */
export const INSTANT_LIMIT = 20000;
export const INSTANT_SMALL_LIMIT = 2500;

export const TRANSFER_PRICE_KEYS = ['instant_small', 'instant_large', 'next_day', 'same_day', 'branch_next_day', 'branch_same_day'] as const;
export type TransferPriceKey = (typeof TRANSFER_PRICE_KEYS)[number];
export type TransferPrices = Record<TransferPriceKey, number>;

export const TRANSFER_PRICE_LABEL: Record<TransferPriceKey, string> = {
  instant_small: 'Instant, up to 2,500',
  instant_large: 'Instant, 2,500 to 20,000',
  next_day: 'Online, next day',
  same_day: 'Online, same day',
  branch_next_day: 'Branch, next day',
  branch_same_day: 'Branch, same day',
};

/** Published Saudi bank prices (0.50 / 1 / 5 / 7 / 15 / 25) with 15% VAT; companies may pay others. */
export const SAUDI_TRANSFER_PRICES: TransferPrices = {
  instant_small: 0.58,
  instant_large: 1.15,
  next_day: 5.75,
  same_day: 8.05,
  branch_next_day: 17.25,
  branch_same_day: 28.75,
};

/** A bank's own prices, else the published Saudi ones for a SAR company, else none. */
export function transferPricesFor(accountId: string | null | undefined, saved: Record<string, TransferPrices> | null | undefined, currency: string): TransferPrices | null {
  return (accountId ? saved?.[accountId] : undefined) ?? (currency === 'SAR' ? SAUDI_TRANSFER_PRICES : null);
}

/** The ways an amount can be sent. */
export const transferWaysFor = (amount: number): TransferWay[] => TRANSFER_WAYS.filter((w) => w !== 'instant' || amount <= INSTANT_LIMIT);

/** The usual way: instant while the amount allows it. A card or cheque is not a transfer. */
export function usualTransferWay(amount: number, method?: string | null): TransferWay {
  if (method === 'Card' || method === 'Cheque') return 'other';
  return amount <= INSTANT_LIMIT ? 'instant' : 'same_day';
}

/** What the bank should take for one transfer of this amount; 0 when it isn't known. */
export function transferFee(way: TransferWay, amount: number, prices: TransferPrices | null): number {
  if (!prices || !(amount > 0) || way === 'same_bank' || way === 'other') return 0;
  if (way === 'instant') return amount <= INSTANT_SMALL_LIMIT ? prices.instant_small : prices.instant_large;
  return prices[way];
}
