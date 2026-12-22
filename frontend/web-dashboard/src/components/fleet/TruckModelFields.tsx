import { TRUCK_MODELS } from '@mercon/shared-types';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const label = 'text-[11px] font-semibold text-slate-700 dark:text-slate-300';

/** The truck's model (FTR, FSR, Dyna suggested, anything can be typed) and its model year; both optional. */
export default function TruckModelFields({ model, year, onModel, onYear }: {
  model: string; year: string; onModel: (v: string) => void; onYear: (v: string) => void;
}) {
  return (
    <>
      <div className="space-y-1">
        <Label htmlFor="model_name" className={label}>Model</Label>
        <Input id="model_name" list="truck-models" maxLength={40} placeholder="FTR, FSR, Dyna…" value={model} onChange={(e) => onModel(e.target.value)} className="h-8 text-xs" />
        <datalist id="truck-models">{TRUCK_MODELS.map((m) => <option key={m} value={m} />)}</datalist>
      </div>
      <div className="space-y-1">
        <Label htmlFor="model_year" className={label}>Year</Label>
        <Input id="model_year" inputMode="numeric" placeholder="e.g. 2019" value={year} onChange={(e) => onYear(e.target.value.replace(/\D/g, '').slice(0, 4))} className="h-8 text-xs" />
      </div>
    </>
  );
}
