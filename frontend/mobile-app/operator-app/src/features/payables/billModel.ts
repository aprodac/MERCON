/** Small rules shared by the bill screens: what a bill's tag says, how late it is, which group it sits in. */
import { daysBetween, riyadhYmd, todayYmd } from '../finance/financeUi';
import type { Bill } from './payablesApi';

type TagTone = 'good' | 'warn' | 'bad' | 'muted' | 'info';

export const isOpen = (b: Bill) => (b.status === 'Approved' || b.status === 'PartiallyPaid') && b.balance_due > 0.004;
/** Days until due (negative = late); null with no due date. */
export const dueIn = (b: Bill) => (b.due_date ? daysBetween(todayYmd(), riyadhYmd(b.due_date)) : null);
export const isOverdue = (b: Bill) => isOpen(b) && (dueIn(b) ?? 0) < 0;

export function billTag(b: Bill): { text: string; tone: TagTone } {
  if (b.status === 'Draft') return { text: 'Draft', tone: 'muted' };
  if (b.status === 'Void') return { text: 'Void', tone: 'muted' };
  if (b.status === 'Paid') return { text: 'Paid', tone: 'good' };
  if (isOverdue(b)) return { text: 'Overdue', tone: 'bad' };
  if (b.status === 'PartiallyPaid') return { text: 'Part paid', tone: 'info' };
  return { text: 'To pay', tone: 'warn' };
}

export function dueLine(b: Bill): { text: string; bad?: boolean } | null {
  if (!isOpen(b) && b.status !== 'Draft') return null;
  const d = dueIn(b);
  if (d === null) return { text: 'No due date' };
  if (d < 0) return { text: `${-d} day${d === -1 ? '' : 's'} late`, bad: true };
  if (d === 0) return { text: 'Due today', bad: true };
  return { text: `Due in ${d} day${d === 1 ? '' : 's'}` };
}

export type DueGroup = 'late' | 'week' | 'later' | 'none';
export const DUE_GROUPS: { key: DueGroup; label: string }[] = [
  { key: 'late', label: 'Late' },
  { key: 'week', label: 'Due in the next 7 days' },
  { key: 'later', label: 'Due later' },
  { key: 'none', label: 'No due date' },
];
export function dueGroup(b: Bill): DueGroup {
  const d = dueIn(b);
  if (d === null) return 'none';
  if (d < 0) return 'late';
  if (d <= 7) return 'week';
  return 'later';
}
