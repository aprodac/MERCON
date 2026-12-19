import { CalendarCheck } from 'lucide-react';
import { dayInZone, monthlySetDay, shiftDay } from '@mercon/shared-types';

/**
 * "Monthly set" choice on Create / Edit trip (voice note 19 Dec: a trip made for after midnight
 * landed in the next day's set and had to be deleted and re-timed). Only where the trip is
 * grouped on Monthly sets changes — never its times, stops or price.
 */

const dayTitle = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(Date.UTC(y, m - 1, d)));
};

function Pill({ on, label, sub, onClick }: { on: boolean; label: string; sub?: string; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick}
      className={`px-3 py-1.5 rounded-lg border text-left transition-colors ${on ? 'border-[#7651D6] bg-[#F3EEFD] text-[#5B39BF]' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-200'}`}>
      <span className="block text-xs font-black">{label}</span>
      {sub ? <span className="block text-[11px] text-slate-500">{sub}</span> : null}
    </button>
  );
}

function Frame({ hint, children }: { hint: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 mb-2 rounded-xl border border-[#E4DCF8] bg-[#FBF9FF] dark:bg-slate-900 dark:border-slate-700">
      <span className="flex items-center gap-1.5 text-xs font-black text-[#534AB7]"><CalendarCheck className="w-4 h-4" /> Monthly set</span>
      <div role="radiogroup" aria-label="Monthly set" className="flex flex-wrap gap-2">{children}</div>
      <span className="text-[11px] text-slate-500 basis-full sm:basis-auto">{hint}</span>
    </div>
  );
}

/** Create trip: one choice for every trip made, counted from each trip's pickup day. */
export function MonthlySetOffsetField({ value, onChange, pickupTime }: { value: number | null; onChange: (v: number | null) => void; pickupTime?: string }) {
  const early = !!pickupTime && /^\d{1,2}:\d{2}/.test(pickupTime) && Number(pickupTime.split(':')[0]) < 6;
  return (
    <Frame hint={value === null
      ? `Pickups before 06:00 go in the day before's set${pickupTime ? ` (at ${pickupTime}: ${early ? 'the day before' : 'the pickup day'})` : ''}. Can be changed later.`
      : value === -1 ? 'Every trip goes in the set of the day before its pickup.' : 'Every trip goes in the set of its own pickup day.'}>
      <Pill on={value === null} label="Automatic" onClick={() => onChange(null)} />
      <Pill on={value === -1} label="Day before" onClick={() => onChange(-1)} />
      <Pill on={value === 0} label="Pickup day" onClick={() => onChange(0)} />
    </Frame>
  );
}

/** Edit trip: automatic, or the set of the day before / of / after its loading day. */
export function MonthlySetDayField({ loadIso, tz, value, onChange }: { loadIso: string | null; tz: string; value: string | null; onChange: (v: string | null) => void }) {
  if (!loadIso || Number.isNaN(Date.parse(loadIso))) return null;
  const loadDay = dayInZone(loadIso, tz);
  const auto = monthlySetDay(loadIso, tz);
  const selected = value && value !== auto ? value : null;
  const days = [shiftDay(loadDay, -1), loadDay, shiftDay(loadDay, 1)];
  if (selected && !days.includes(selected)) days.push(selected);
  const rel = (d: string) => (d === loadDay ? 'loading day' : d === shiftDay(loadDay, -1) ? 'day before' : d === shiftDay(loadDay, 1) ? 'day after' : 'chosen');
  return (
    <Frame hint={selected ? `Shows in ${dayTitle(selected)}'s set. Times, stops and price stay the same.` : 'Loads before 06:00 count to the day before.'}>
      <Pill on={!selected} label="Automatic" sub={`${dayTitle(auto)}'s set`} onClick={() => onChange(null)} />
      {days.filter((d) => d !== auto).map((d) => (
        <Pill key={d} on={selected === d} label={`${dayTitle(d)}'s set`} sub={rel(d)} onClick={() => onChange(d)} />
      ))}
    </Frame>
  );
}
