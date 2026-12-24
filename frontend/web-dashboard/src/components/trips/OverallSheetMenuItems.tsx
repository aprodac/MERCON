/**
 * Overall trip sheet (every company, the office's own layout) inside an Export menu of the trips
 * pages: one click downloads the period named on the item; the last one opens the sheet's page to
 * look first or pick another day or month (owner, 24 Dec: "easily exporting from trips page").
 */
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { CalendarDays, FileSpreadsheet } from 'lucide-react';

import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { useModuleEnabled } from '@/components/auth/RequireModule';
import { reportTemplateService } from '@/services/reportTemplateService';

export interface SheetPeriod { label: string; start: string; end: string }

export async function downloadOverallSheet(p: { start: string; end: string }) {
  const id = toast.loading('Making the overall trip sheet…');
  try {
    await reportTemplateService.downloadOverall({ startDate: p.start, endDate: p.end });
    toast.success('Overall trip sheet downloaded', { id });
  } catch {
    toast.error('Could not make the sheet. Please try again.', { id });
  }
}

export default function OverallSheetMenuItems({ periods }: { periods: SheetPeriod[] }) {
  const navigate = useNavigate();
  const templates = useModuleEnabled('company-reports');
  const reports = useModuleEnabled('reports');
  if (!templates) return null;
  const item = 'cursor-pointer text-xs font-semibold py-2 px-2.5 rounded-lg flex items-center gap-2';
  const first = periods[0];
  return (
    <>
      <DropdownMenuLabel className="text-[11px] font-semibold text-slate-500 px-2 py-1">Overall trip sheet · all companies</DropdownMenuLabel>
      {periods.map((p) => (
        <DropdownMenuItem key={p.label} onClick={() => void downloadOverallSheet(p)} className={item}>
          <FileSpreadsheet className="h-4 w-4 shrink-0 text-brand" />
          <span>{p.label}</span>
        </DropdownMenuItem>
      ))}
      {reports && (
        <DropdownMenuItem onClick={() => navigate(`/reports/overall-trip-sheet?from=${first.start}&to=${first.end}`)} className={item}>
          <CalendarDays className="h-4 w-4 shrink-0 text-slate-500" />
          <span>Another day or month…</span>
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator className="my-1" />
    </>
  );
}
