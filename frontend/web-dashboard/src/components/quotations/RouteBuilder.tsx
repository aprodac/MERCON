import { ArrowDown, ArrowUp, Plus, RotateCcw, X } from 'lucide-react';
import LocationCombobox from '@/components/quotations/LocationCombobox';
import { cn } from '@/lib/utils';

/** One stop on a route line as the form holds it. */
export interface RouteRow {
  id: string;
  locationId: string;
  locationName?: string;
  /** Load (Pickup) or Offload (Dropoff). The first stop of a leg is always a load, the last an offload. */
  kind?: 'Pickup' | 'Dropoff';
}

export const newRowId = () => `stop-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

/** The return leg the form starts from: the far end (load) back to the start (offload). */
export function reverseOf(going: RouteRow[]): RouteRow[] {
  if (going.length < 2) return [];
  const first = going[0];
  const last = going[going.length - 1];
  return [
    // Fixed ids: the default return is drawn again on every change, and a new id would close an open picker.
    { id: 'return-start', locationId: last.locationId, locationName: last.locationName, kind: 'Pickup' },
    { id: 'return-end', locationId: first.locationId, locationName: first.locationName, kind: 'Dropoff' },
  ];
}

interface LegProps {
  title: string;
  hint: string;
  rows: RouteRow[];
  customerId: string;
  onChange: (rows: RouteRow[]) => void;
  onCustomer?: (id: string) => void;
  /** A leg drawn in the return colour. */
  tone: 'going' | 'return';
  extra?: React.ReactNode;
}

const kindOf = (rows: RouteRow[], i: number): 'Pickup' | 'Dropoff' =>
  i === 0 ? 'Pickup' : i === rows.length - 1 ? 'Dropoff' : rows[i].kind ?? 'Dropoff';

/** One leg: an ordered list of stops, a stop can be put between any two. */
function Leg({ title, hint, rows, customerId, onChange, onCustomer, tone, extra }: LegProps) {
  const set = (i: number, patch: Partial<RouteRow>) => onChange(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const insertAt = (i: number) =>
    onChange([...rows.slice(0, i), { id: newRowId(), locationId: '', kind: 'Dropoff' }, ...rows.slice(i)]);
  const remove = (i: number) => onChange(rows.filter((_, k) => k !== i));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const accent = tone === 'going' ? 'bg-[#FA634E]' : 'bg-sky-600';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wide text-slate-700 dark:text-slate-200">
          <span className={cn('h-2 w-2 rounded-full', accent)} /> {title}
          <span className="normal-case tracking-normal font-semibold text-slate-400">{hint}</span>
        </span>
        {extra}
      </div>
      <ol className="relative">
        {rows.map((row, i) => {
          const kind = kindOf(rows, i);
          const end = i === 0 || i === rows.length - 1;
          return (
            <li key={row.id}>
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-black text-white',
                    accent,
                  )}
                >
                  {i + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <LocationCombobox
                    customerId={customerId}
                    value={row.locationId}
                    onChange={(val, loc) => {
                      set(i, { locationId: val, locationName: loc?.name || val });
                      if (loc?.customerId) onCustomer?.(loc.customerId);
                    }}
                    placeholder={i === 0 ? 'Where it loads…' : i === rows.length - 1 ? 'Where it offloads…' : 'Choose a place…'}
                  />
                </div>
                {/* Load / Offload: fixed at the ends, a choice in the middle. */}
                <div className="flex shrink-0 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 text-[10px] font-extrabold">
                  {(['Pickup', 'Dropoff'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      disabled={end}
                      onClick={() => set(i, { kind: k })}
                      aria-pressed={kind === k}
                      className={cn(
                        'px-2 py-1.5 transition-colors',
                        kind === k
                          ? k === 'Pickup'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-700 text-white'
                          : 'bg-white dark:bg-slate-900 text-slate-400 hover:text-slate-700',
                        end && kind !== k && 'opacity-40',
                        end && 'cursor-default',
                      )}
                    >
                      {k === 'Pickup' ? 'Load' : 'Offload'}
                    </button>
                  ))}
                </div>
                <div className="flex shrink-0 items-center">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move stop ${i + 1} up`} className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30">
                    <ArrowUp size={13} />
                  </button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`Move stop ${i + 1} down`} className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30">
                    <ArrowDown size={13} />
                  </button>
                  <button type="button" onClick={() => remove(i)} disabled={rows.length <= 2} aria-label={`Remove stop ${i + 1}`} className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30">
                    <X size={14} />
                  </button>
                </div>
              </div>
              {i < rows.length - 1 && (
                <div className="flex items-center gap-2 py-0.5 pl-[11px]">
                  <span className={cn('h-5 w-0.5 rounded', tone === 'going' ? 'bg-[#FA634E]/30' : 'bg-sky-600/30')} />
                  <button
                    type="button"
                    onClick={() => insertAt(i + 1)}
                    className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold text-slate-400 hover:bg-slate-100 hover:text-[#FA634E] dark:hover:bg-slate-800"
                  >
                    <Plus size={10} /> Add stop here
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

interface RouteBuilderProps {
  going: RouteRow[];
  /** The return leg, for round trips. null: the way out backwards (far end → start). */
  returnRows: RouteRow[] | null;
  roundTrip: boolean;
  customerId: string;
  onGoing: (rows: RouteRow[]) => void;
  onReturn: (rows: RouteRow[] | null) => void;
  onCustomer?: (id: string) => void;
}

/**
 * The route as one ordered list per leg (Mercon, 19 Dec: "Jeddah → Makkah → Taif, and back
 * Taif → Jeddah without Makkah"). Every stop says whether it loads or offloads; the return of
 * a round trip starts as the way out backwards and can be changed stop by stop.
 */
export default function RouteBuilder({ going, returnRows, roundTrip, customerId, onGoing, onReturn, onCustomer }: RouteBuilderProps) {
  const ret = returnRows ?? reverseOf(going);
  return (
    <div className="space-y-3 rounded-xl border border-slate-200/80 dark:border-slate-800 p-3">
      <Leg title="Going" hint="in the order the truck drives" rows={going} customerId={customerId} onChange={onGoing} onCustomer={onCustomer} tone="going" />
      {roundTrip && (
        <div className="border-t border-dashed border-slate-200 dark:border-slate-700 pt-3">
          <Leg
            title="Return"
            hint={returnRows ? 'set by hand' : 'the way out backwards — change any stop'}
            rows={ret}
            customerId={customerId}
            onChange={(rows) => onReturn(rows)}
            onCustomer={onCustomer}
            tone="return"
            extra={
              returnRows ? (
                <button
                  type="button"
                  onClick={() => onReturn(null)}
                  className="flex items-center gap-1 text-[10px] font-bold text-slate-500 hover:text-[#FA634E]"
                >
                  <RotateCcw size={11} /> Same as going, backwards
                </button>
              ) : null
            }
          />
        </div>
      )}
    </div>
  );
}
