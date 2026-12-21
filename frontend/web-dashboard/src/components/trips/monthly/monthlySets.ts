// The grouping/counts/chips logic lives in @mercon/shared-types (monthlySetBoard) so the
// operator app's "Monthly sets" screen uses the same code. Re-exported for the web page.
export {
  isMonthlyTrip, setDayOf, tripsInSet, setCounts, setProgressLine, setStatusChip, fmtClock, loadingTime, loadingSpan,
  previousSetBanner, setWhatsAppMessage, busiestMonthlyCustomer,
  type SetCounts, type SetChipTone,
} from '@mercon/shared-types';
