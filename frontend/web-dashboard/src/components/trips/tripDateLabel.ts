import { addDays, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, startOfMonth, startOfWeek, subDays } from 'date-fns';
import type { DateRange } from 'react-day-picker';
import type { DateFilterType } from './TripDateFilterPicker';

const NAMES: Partial<Record<DateFilterType, string>> = {
  All: 'All dates',
  '3Days': 'Yesterday to tomorrow',
  Today: 'Today',
  Yesterday: 'Yesterday',
  ThisWeek: 'This week',
  ThisMonth: 'This month',
};
export const dateFilterName = (f: DateFilterType) => NAMES[f] ?? 'Chosen dates';

/** The days a filter covers, `today` being the company's day. The server works out the same ones (tripDays listWindow). */
export function dateFilterDays(f: DateFilterType, custom: DateRange | undefined, today: Date): { from: Date; to: Date } | null {
  switch (f) {
    case 'Today': return { from: today, to: today };
    case 'Yesterday': return { from: subDays(today, 1), to: subDays(today, 1) };
    case '3Days': return { from: subDays(today, 1), to: addDays(today, 1) };
    case 'ThisWeek': return { from: startOfWeek(today, { weekStartsOn: 0 }), to: endOfWeek(today, { weekStartsOn: 0 }) };
    case 'ThisMonth': return { from: startOfMonth(today), to: endOfMonth(today) };
    case 'Custom': return custom?.from ? { from: custom.from, to: custom.to ?? custom.from } : null;
    default: return null;
  }
}

/** "21 Dec", "20–26 Dec", "28 Dec – 3 Jan". */
export function daysText(days: { from: Date; to: Date } | null): string {
  if (!days) return '';
  const { from, to } = days;
  if (isSameDay(from, to)) return format(from, 'd MMM');
  return isSameMonth(from, to) ? `${format(from, 'd')}–${format(to, 'd MMM')}` : `${format(from, 'd MMM')} – ${format(to, 'd MMM')}`;
}
