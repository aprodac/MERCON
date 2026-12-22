import { useState } from 'react';
import { TRUCK_MODELS } from '@mercon/shared-types';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const label = 'text-[11px] font-semibold text-slate-700 dark:text-slate-300';

/** FTR, FSR, Dyna or Other (which opens a box to type in), and the year; both optional. */
export default function TruckModelFields({ model, year, onModel, onYear }: {
  model: string; year: string; onModel: (v: string) => void; onYear: (v: string) => void;
}) {
  const [otherOpen, setOtherOpen] = useState(false);
  const known = TRUCK_MODELS.includes(model);
  const other = !known && (otherOpen || !!model);
  const chip = (text: string, on: boolean, press: () => void) => (
    <button key={text} type="button" aria-pressed={on} onClick={press}
      className={`h-8 rounded-lg border px-2.5 text-xs font-semibold ${on ? 'border-[#C43D29] bg-[#C43D29] text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'}`}>
      {text}
    </button>
  );
  return (
    <>
      <div className="space-y-1">
        <Label className={label}>Model</Label>
        <div className="flex flex-wrap gap-1.5">
          {TRUCK_MODELS.map((m) => chip(m, model === m, () => { setOtherOpen(false); onModel(model === m ? '' : m); }))}
          {chip('Other', other, () => { setOtherOpen(!other); onModel(''); })}
        </div>
        {other && <Input id="model_other" aria-label="Other model" autoFocus={otherOpen} maxLength={40} placeholder="Type it here" value={model} onChange={(e) => onModel(e.target.value)} className="h-8 text-xs" />}
      </div>
      <div className="space-y-1">
        <Label htmlFor="model_year" className={label}>Year</Label>
        <Input id="model_year" inputMode="numeric" placeholder="e.g. 2019" value={year} onChange={(e) => onYear(e.target.value.replace(/\D/g, '').slice(0, 4))} className="h-8 text-xs" />
      </div>
    </>
  );
}
