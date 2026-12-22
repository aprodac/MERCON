import * as React from 'react';
import { format } from 'date-fns';
import { DateRange } from 'react-day-picker';
import {
  Calendar as CalendarIcon,
  ChevronDown,
  Check,
  CalendarDays,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { toZonedDisplay, useDeploymentTimezone } from '@/lib/datetime';
import { dateFilterDays, dateFilterName, daysText } from './tripDateLabel';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export type DateFilterType = 'All' | '3Days' | 'Today' | 'Yesterday' | 'ThisWeek' | 'Last7Days' | 'ThisMonth' | 'Last30Days' | 'Custom';

export interface TripDateFilterPickerProps {
  dateFilter: DateFilterType;
  setDateFilter: (filter: DateFilterType) => void;
  customDateRange?: DateRange;
  setCustomDateRange: (range: DateRange | undefined) => void;
  onFilterChange?: () => void;
}

const PRESETS: DateFilterType[] = ['Today', 'Yesterday', '3Days', 'ThisWeek', 'ThisMonth', 'All'];

export function TripDateFilterPicker({
  dateFilter,
  setDateFilter,
  customDateRange,
  setCustomDateRange,
  onFilterChange,
}: TripDateFilterPickerProps) {
  const [open, setOpen] = React.useState(false);
  const [isCustomMode, setIsCustomMode] = React.useState(false);
  const [tempRange, setTempRange] = React.useState<DateRange | undefined>(customDateRange);

  const tz = useDeploymentTimezone();
  const today = toZonedDisplay(new Date(), tz);

  React.useEffect(() => {
    setTempRange(customDateRange);
    if (!open) {
      setIsCustomMode(false);
    }
  }, [customDateRange, open]);

  const handleSelectPreset = (preset: DateFilterType) => {
    setDateFilter(preset);
    setCustomDateRange(undefined);
    setTempRange(undefined);
    setOpen(false);
    onFilterChange?.();
  };

  const handleApplyCustomRange = () => {
    if (tempRange?.from) {
      setCustomDateRange(tempRange);
      setDateFilter('Custom');
      setOpen(false);
      onFilterChange?.();
    }
  };

  const days = daysText(dateFilterDays(dateFilter, customDateRange, today));
  const buttonLabel = dateFilter === 'Custom' ? days : [dateFilterName(dateFilter), days].filter(Boolean).join(' · ');

  const isFiltered = dateFilter !== 'All';

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="h-8 px-2.5 min-w-48 whitespace-nowrap shrink-0 border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold rounded-lg shadow-2xs flex items-center justify-between gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors cursor-pointer outline-none"
        >
          <div className="flex items-center gap-2 whitespace-nowrap min-w-0 flex-1">
            <CalendarIcon className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <span className={cn(isFiltered && "text-brand font-bold", "truncate flex-1 text-left")}>{buttonLabel}</span>
          </div>
          <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0 opacity-70" />
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        sideOffset={6}
        className={cn(
          "shadow-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-2xl z-50 transition-all",
          isCustomMode ? "w-[330px] p-3" : "w-64 p-1.5"
        )}
      >
        {!isCustomMode ? (
          <div>
            <div className="px-2 py-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              Date Filter
            </div>

            <div className="space-y-0.5">
              {PRESETS.map((preset) => {
                const isActive = dateFilter === preset;

                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    className={cn(
                      "w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center justify-between cursor-pointer",
                      isActive
                        ? "bg-orange-50 dark:bg-orange-950/40 text-brand font-bold"
                        : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    )}
                  >
                    <span>{dateFilterName(preset)}</span>
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400 tabular-nums">
                      {daysText(dateFilterDays(preset, undefined, today))}
                      {isActive && <Check className="h-3.5 w-3.5 text-brand" />}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

            <button
              type="button"
              onClick={() => setIsCustomMode(true)}
              className={cn(
                "w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center justify-between cursor-pointer",
                dateFilter === 'Custom'
                  ? "bg-orange-50 dark:bg-orange-950/40 text-brand font-bold"
                  : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              )}
            >
              <div className="flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
                <span>Custom Range...</span>
              </div>
              <ChevronDown className="h-3.5 w-3.5 -rotate-90 text-slate-400" />
            </button>
          </div>
        ) : (
          /* Custom Calendar Mode inside little box */
          <div className="p-1 space-y-2">
            <div className="flex items-center justify-between pb-2 mb-1 border-b border-slate-100 dark:border-slate-800 px-1">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Custom Range</span>

              <span className="text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300 truncate max-w-[150px]">
                {tempRange?.from ? (
                  tempRange.to ? (
                    `${format(tempRange.from, 'MMM d')} – ${format(tempRange.to, 'MMM d')}`
                  ) : (
                    format(tempRange.from, 'MMM d, yyyy')
                  )
                ) : (
                  'Select range'
                )}
              </span>
            </div>

            <div className="flex justify-center relative pt-1">
              <Calendar
                mode="range"
                selected={tempRange}
                onSelect={setTempRange}
                numberOfMonths={1}
                captionLayout="dropdown"
                className="p-0 select-none"
              />
            </div>

            <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsCustomMode(false)}
                className="h-7 text-xs px-2 rounded-lg text-slate-500 cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!tempRange?.from}
                onClick={handleApplyCustomRange}
                className="h-7 text-xs px-3 rounded-lg bg-brand hover:bg-[#d13d0d] text-white font-bold shadow-xs cursor-pointer disabled:opacity-50"
              >
                Apply
              </Button>
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

