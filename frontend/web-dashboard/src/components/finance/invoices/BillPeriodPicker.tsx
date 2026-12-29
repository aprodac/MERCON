import { SegmentedControl } from '@/components/finance/kit/SegmentedControl';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ALL_MONTHS, BILL_KINDS, monthLabel, type BillKind } from '@/lib/finance/billPeriod';

/** Which month, and monthly-contract trips, extra trips or both. */
export function BillPeriodPicker({ months, month, kind, onMonth, onKind }: { months: string[]; month: string; kind: BillKind; onMonth: (m: string) => void; onKind: (k: BillKind) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={month} onValueChange={onMonth}>
        <SelectTrigger className="h-9 w-44 text-xs font-medium" aria-label="Month"><SelectValue /></SelectTrigger>
        <SelectContent>
          {months.map((m) => <SelectItem key={m} value={m} className="text-xs">{monthLabel(m)}</SelectItem>)}
          <SelectItem value={ALL_MONTHS} className="text-xs">All months</SelectItem>
        </SelectContent>
      </Select>
      <SegmentedControl aria-label="Kind of trips" value={kind} onChange={onKind} options={BILL_KINDS} />
    </div>
  );
}
