import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { AccountingPeriod } from '@mercon/shared-types';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StatusPill } from '@/components/finance/kit/StatusPill';

export const ALL_PERIODS = 'all';
export const NO_COMPARE = 'none';

/** Which accounting period the report covers, with arrows to step month by month. */
export function TrialBalancePeriodPicker({ periods, value, onChange }: { periods: AccountingPeriod[]; value: string; onChange: (id: string) => void }) {
  // Newest first, so the earlier period is the next one along
  const index = periods.findIndex((p) => p.id === value);
  const earlier = index >= 0 ? periods[index + 1] : undefined;
  const later = index > 0 ? periods[index - 1] : undefined;

  return (
    <div className="flex items-center gap-1">
      <Button variant="outline" size="icon" className="size-8" disabled={!earlier} aria-label="Earlier period" title={earlier?.name ?? 'Earlier period'} onClick={() => earlier && onChange(earlier.id)}>
        <ChevronLeft className="size-3.5" />
      </Button>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-8 w-56 text-xs font-medium" aria-label="Accounting period">
          <SelectValue placeholder="Choose a period" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_PERIODS} className="text-xs">
            All periods
          </SelectItem>
          {periods.map((p) => (
            <SelectItem key={p.id} value={p.id} className="text-xs">
              <span className="flex items-center gap-2">
                {p.name} <StatusPill kind="period" status={p.status} />
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button variant="outline" size="icon" className="size-8" disabled={!later} aria-label="Later period" title={later?.name ?? 'Later period'} onClick={() => later && onChange(later.id)}>
        <ChevronRight className="size-3.5" />
      </Button>
    </div>
  );
}

/** The period to set the report against. */
export function TrialBalanceComparePicker({ periods, value, onChange }: { periods: AccountingPeriod[]; value: string; onChange: (id: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-8 w-48 text-xs" aria-label="Compare with">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NO_COMPARE} className="text-xs">
          No comparison
        </SelectItem>
        {periods.map((p) => (
          <SelectItem key={p.id} value={p.id} className="text-xs">
            vs {p.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
