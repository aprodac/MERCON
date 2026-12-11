/**
 * The company's currency, for display. Settings.baseCurrency (e.g. 'SAR', 'INR') comes with the
 * public settings; `useApplyBranding` stores it here when the app opens. Money labels call `cur()`
 * ("₹" for INR, "SAR" for SAR) and new records default to `appCurrency()` (the code).
 *
 * Kept in localStorage so the first paint after a reload already shows the right currency.
 */
const KEY = 'app.baseCurrency';
const SYMBOLS: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AED: 'AED', SAR: 'SAR' };

let code = (() => {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    return v && /^[A-Z]{3}$/.test(v) ? v : 'SAR';
  } catch {
    return 'SAR';
  }
})();

/** The company's currency code, e.g. 'INR'. */
export function appCurrency(): string {
  return code;
}

/** The label to show before an amount: '₹' for INR, otherwise the code ('SAR'). */
export function cur(currency?: string | null): string {
  const c = (currency || code).toUpperCase();
  return SYMBOLS[c] ?? c;
}

/** Stores the company's currency; true when it changed (the caller reloads so every label follows). */
export function setAppCurrency(next: string | null | undefined): boolean {
  const c = (next || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(c) || c === code) return false;
  code = c;
  try { localStorage.setItem(KEY, c); } catch { /* private mode: this session only */ }
  return true;
}
