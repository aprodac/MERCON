// The grouping/counts/chips logic lives in @mercon/shared-types (monthlySetBoard) so the
// operator app's "Monthly sets" screen uses the same code. Re-exported for the web page.
export {
  isMonthlyTrip, setDayOf, tripsInSet, setCounts, setProgressLine, setStatusChip, fmtClock, loadingTime, loadingSpan,
  previousSetBanner, setWhatsAppMessage, busiestMonthlyCustomer,
  type SetCounts, type SetChipTone,
} from '@mercon/shared-types';

/**
 * How the monthly board keeps itself current (voice note 24 Dec: two trips completed, the set still
 * said 9 of 12). The site's queries don't reload when a page is opened again, even after a trip was
 * changed, so the board says so itself: on coming back to it, on returning to the tab, and each minute.
 */
export const LIVE_BOARD = { refetchOnMount: true, refetchOnWindowFocus: true, refetchInterval: 60_000 } as const;
