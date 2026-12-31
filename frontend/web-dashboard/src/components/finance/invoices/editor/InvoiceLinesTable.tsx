/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from 'react';
import { ChevronDown, FileSpreadsheet, Plus, Trash2, Truck } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { BillPeriodPicker } from '@/components/finance/invoices/BillPeriodPicker';
import { ALL_MONTHS, billMonths, defaultMonth, pickGroups, tripDay, type BillKind } from '@/lib/finance/billPeriod';
import type { BillGroup } from '@/services/financeService';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { billedLines, lineFigures, type DraftLine } from '@/lib/finance/invoiceDraft';
import { tripDestination, tripOrigin, tripRef } from '@/lib/finance/tripBilling';
import { cn } from '@/lib/utils';
import { cur } from '@/lib/currency';

/** Descriptions offered when adding a charge line; any text can be typed instead. */
const CHARGE_PRESETS = ['Waiting & labour charges', 'Additional stop charges', 'Detention charges', 'Offloading charges'];

const th = 'px-2 py-2 text-xs font-semibold text-foreground whitespace-nowrap';
const td = 'px-2 py-1 text-xs align-middle';
// Cells read as text until hovered or focused, like a spreadsheet
const cellInput =
  'h-7 rounded-md border-transparent bg-transparent px-2 text-xs shadow-none hover:border-border focus-visible:border-ring focus-visible:bg-background';

function NumberCell({
  value,
  onChange,
  label,
  step = '0.01',
  min = 0,
  max,
  className,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  step?: string;
  min?: number;
  max?: number;
  className?: string;
}) {
  return (
    <Input
      type="number"
      inputMode="decimal"
      step={step}
      min={min}
      max={max}
      aria-label={label}
      value={Number.isFinite(value) && value !== 0 ? value : ''}
      placeholder="0"
      onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))}
      onFocus={(e) => e.target.select()}
      className={cn(cellInput, 'fin-num text-right [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none', className)}
    />
  );
}

function VatCell({ value, defaultRate, onChange, label }: { value: number | null; defaultRate: number; onChange: (v: number | null) => void; label: string }) {
  const options = [...new Set([15, 0, defaultRate])].sort((a, b) => b - a);
  return (
    <Select value={value === null ? 'default' : String(value)} onValueChange={(v) => onChange(v === 'default' ? null : Number(v))}>
      <SelectTrigger aria-label={label} className={cn(cellInput, 'w-full gap-1 [&>span]:flex-1 [&>span]:whitespace-nowrap [&>span]:text-right [&>svg]:size-3 [&>svg]:opacity-40')}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        <SelectItem value="default" className="text-xs">
          {defaultRate}% default
        </SelectItem>
        {options.map((r) => (
          <SelectItem key={r} value={String(r)} className="text-xs">
            {r === 0 ? '0% zero-rated' : `${r}%`}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Every line of the draft in one grid: trip lines (rate fixed by the trip's billing amount) and
 * charge lines (fully editable). Discount and VAT can be set per line.
 */
export function InvoiceLinesTable({
  lines,
  tripsById,
  defaultTaxRate,
  onChange,
  onRemove,
  onAddLine,
  onPickTrips,
  onImport,
  loadingTrips,
  groups,
  today,
  onAddPeriod,
  customerChosen,
  unbilled,
}: {
  lines: DraftLine[];
  tripsById: Map<string, any>;
  defaultTaxRate: number;
  onChange: (key: string, patch: Partial<DraftLine>) => void;
  onRemove: (key: string) => void;
  onAddLine: (description?: string) => void;
  onPickTrips: () => void;
  /** Fill the invoice from the customer's confirmed Excel sheet. */
  onImport: () => void;
  loadingTrips: boolean;
  /** The customer's billable trips by month and kind, for the empty invoice. */
  groups: BillGroup[];
  today: string;
  onAddPeriod: (tripIds: string[], month: string, kind: BillKind) => void;
  customerChosen: boolean;
  /** Billable trips of the customer not on this invoice yet. */
  unbilled: { count: number; amount: number };
}) {
  const months = billMonths(groups);
  const [monthChoice, setMonth] = useState<string | null>(null);
  const [kind, setKind] = useState<BillKind>('all');
  const month = monthChoice === ALL_MONTHS || (monthChoice && months.includes(monthChoice)) ? monthChoice : defaultMonth(months, today);
  const period = pickGroups(groups, month, kind);
  const addButtons = (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={onPickTrips} disabled={!customerChosen}>
        <Truck className="size-3.5" /> Add trips
        {unbilled.count > 0 && (
          <Chip tone="brand" size="sm" className="ml-0.5">
            {unbilled.count}
          </Chip>
        )}
      </Button>
      <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={onImport}>
        <FileSpreadsheet className="size-3.5" /> Import from Excel
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
            <Plus className="size-3.5" /> Add charge <ChevronDown className="size-3 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuItem className="text-xs" onSelect={() => onAddLine('')}>
            Blank line
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {CHARGE_PRESETS.map((p) => (
            <DropdownMenuItem key={p} className="text-xs" onSelect={() => onAddLine(p)}>
              {p}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  if (lines.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-4 py-10 text-center">
        <span className="flex size-10 items-center justify-center rounded-full bg-muted">
          <Truck className="size-5 text-muted-foreground" />
        </span>
        {!customerChosen ? (
          <div className="space-y-3">
            <div>
              <p className="text-sm font-medium text-foreground">Choose the customer, or start from their Excel sheet</p>
              <p className="mt-1 text-xs text-muted-foreground">The sheet they confirmed fills in the customer and every line.</p>
            </div>
            <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={onImport}>
              <FileSpreadsheet className="size-3.5" /> Import from Excel
            </Button>
          </div>
        ) : loadingTrips ? (
          <p role="status" className="text-sm text-muted-foreground">Loading completed trips…</p>
        ) : unbilled.count > 0 ? (
          <div className="space-y-3">
            <div>
              <p className="text-sm font-medium text-foreground">Which trips are you billing?</p>
              <p className="mt-1 text-xs text-muted-foreground" aria-live="polite">
                {period.trip_ids.length === 0 ? 'No trips to bill for this choice.' : (
                  <>{period.trip_ids.length} completed {period.trip_ids.length === 1 ? 'trip' : 'trips'} · <span className="fin-num font-medium text-foreground">{cur()} {formatMoney(period.amount)}</span> before VAT</>
                )}
              </p>
            </div>
            <div className="flex justify-center"><BillPeriodPicker months={months} month={month} kind={kind} onMonth={setMonth} onKind={setKind} /></div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button type="button" size="sm" className="h-8 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!period.trip_ids.length} onClick={() => onAddPeriod(period.trip_ids, month, kind)}>
                Add {period.trip_ids.length} {period.trip_ids.length === 1 ? 'trip' : 'trips'}
              </Button>
              <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={onPickTrips}>
                Choose trips
              </Button>
              <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={onImport}>
                <FileSpreadsheet className="size-3.5" /> Import from Excel
              </Button>
              <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" onClick={() => onAddLine('')}>
                Add a charge instead
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <p className="text-sm font-medium text-foreground">No trips waiting to be billed</p>
              <p className="mt-1 text-xs text-muted-foreground">Add a charge line to invoice something else.</p>
            </div>
            <div className="flex justify-center">{addButtons}</div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="table-container min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[720px] border-separate border-spacing-0 text-left">
          <thead className="sticky top-0 z-10 bg-background shadow-xs">
            <tr>
              <th className={cn(th, 'w-8 pl-4 text-muted-foreground')}>#</th>
              <th className={th}>Item</th>
              <th className={cn(th, 'w-16 text-right')}>Qty</th>
              <th className={cn(th, 'w-28 text-right')}>Rate</th>
              <th className={cn(th, 'w-20 text-right')}>Disc. %</th>
              <th className={cn(th, 'w-32 text-right')}>VAT</th>
              <th className={cn(th, 'w-32 pr-3 text-right')}>Amount</th>
              <th className="w-9" aria-label="Remove" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              if (l.kind === 'charge') {
                // A trip's extra charge, under its trip: ticked = billed on this invoice
                const billed = l.included !== false;
                const asBilled = billedLines(lines).find((b) => b.key === l.key) ?? { ...l, tax_rate: null };
                const cf = lineFigures(asBilled, defaultTaxRate);
                const tripName = l.tripId ? tripRef(tripsById.get(l.tripId) ?? { id: l.tripId, ref_id: null }) : 'the trip';
                return (
                  <tr key={l.key} className={cn('[&>td]:border-b [&>td]:border-border/60 hover:bg-muted/30', !billed && 'text-muted-foreground')}>
                    <td className={td} />
                    <td className={td}>
                      <label className="flex min-w-0 cursor-pointer items-center gap-2 px-2 py-0.5 pl-5">
                        <Checkbox
                          checked={billed}
                          onCheckedChange={(v) => onChange(l.key, { included: v === true })}
                          aria-label={`Bill ${l.description} for ${tripName}`}
                        />
                        <span className={cn('truncate', billed ? 'text-foreground' : 'line-through')}>{l.description}</span>
                        <Chip tone={billed ? 'warning' : 'neutral'} size="sm">{billed ? 'Extra charge' : 'Not billed'}</Chip>
                      </label>
                    </td>
                    <td className={cn(td, 'px-4 text-right tabular-nums')}>{l.quantity}</td>
                    <td className={cn(td, 'fin-num px-4 text-right')} title="Set on the trip">{formatMoney(l.rate)}</td>
                    <td className={cn(td, 'px-4 text-right')}>—</td>
                    <td className={cn(td, 'px-4 text-right text-[11px] text-muted-foreground')} title="Extra charges take their trip's VAT rate">
                      {billed ? `${cf.tax_rate}% · as trip` : '—'}
                    </td>
                    <td className={cn(td, 'pr-3 text-right')}>
                      <span className={cn('fin-num', billed ? 'font-medium text-foreground' : 'line-through')}>{formatMoney(cf.amount)}</span>
                    </td>
                    <td className={td} />
                  </tr>
                );
              }
              const f = lineFigures(l, defaultTaxRate);
              const trip = l.tripId ? tripsById.get(l.tripId) : undefined;
              const name = l.kind === 'trip' ? tripRef(trip ?? { id: l.tripId, ref_id: null }) : l.description;
              return (
                <tr key={l.key} className="group [&>td]:border-b [&>td]:border-border/60 hover:bg-muted/30">
                  <td className={cn(td, 'pl-4 text-muted-foreground tabular-nums')}>{lines.slice(0, i + 1).filter((x) => x.kind !== 'charge').length}</td>
                  <td className={td}>
                    {l.kind === 'trip' ? (
                      <div className="min-w-0 px-2 py-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="whitespace-nowrap font-medium text-foreground tabular-nums">{trip ? tripRef(trip) : l.description}</span>
                          <Chip tone="info" size="sm">Trip</Chip>
                          {trip?.vehicle_type && <span className="truncate text-[11px] text-muted-foreground">{trip.vehicle_type}</span>}
                        </div>
                        {trip && (
                          <p className="truncate text-[11px] text-muted-foreground">
                            {tripDay(trip) && `${formatDate(tripDay(trip))} · `}{tripOrigin(trip)} → {tripDestination(trip)}
                          </p>
                        )}
                      </div>
                    ) : (
                      <Input
                        value={l.description}
                        onChange={(e) => onChange(l.key, { description: e.target.value })}
                        placeholder="Describe the charge"
                        aria-label={`Line ${i + 1} description`}
                        autoFocus={!l.description && l.rate === 0}
                        className={cn(cellInput, 'font-medium', !l.description.trim() && 'border-border')}
                      />
                    )}
                  </td>
                  <td className={td}>
                    {l.kind === 'trip' ? (
                      <span className="block px-2 text-right tabular-nums text-muted-foreground">1</span>
                    ) : (
                      <NumberCell value={l.quantity} step="1" min={1} label={`Line ${i + 1} quantity`} onChange={(v) => onChange(l.key, { quantity: v })} />
                    )}
                  </td>
                  <td className={td}>
                    {l.kind === 'trip' ? (
                      <span className="fin-num block px-2 text-right" title="The trip's billing amount">
                        {formatMoney(l.rate)}
                      </span>
                    ) : (
                      <NumberCell value={l.rate} label={`Line ${i + 1} rate`} onChange={(v) => onChange(l.key, { rate: Math.max(0, v) })} />
                    )}
                  </td>
                  <td className={td}>
                    <NumberCell value={l.discount_pct} max={100} label={`Line ${i + 1} discount percent`} onChange={(v) => onChange(l.key, { discount_pct: Math.min(100, Math.max(0, v)) })} />
                  </td>
                  <td className={td}>
                    <VatCell value={l.tax_rate} defaultRate={defaultTaxRate} label={`Line ${i + 1} VAT`} onChange={(v) => onChange(l.key, { tax_rate: v })} />
                  </td>
                  <td className={cn(td, 'pr-3 text-right')}>
                    <span className="fin-num font-medium text-foreground">{formatMoney(f.amount)}</span>
                    {f.discount > 0 && (
                      <span className="fin-num block text-[10px] text-muted-foreground line-through">{formatMoney(f.gross)}</span>
                    )}
                  </td>
                  <td className={cn(td, 'pr-2')}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100"
                      aria-label={`Remove ${name || `line ${i + 1}`}`}
                      title="Remove line"
                      onClick={() => onRemove(l.key)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-2">
        {addButtons}
        {unbilled.count > 0 && (
          <button type="button" onClick={onPickTrips} className="text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
            {unbilled.count} more unbilled {unbilled.count === 1 ? 'trip' : 'trips'} (<span className="fin-num">{cur()} {formatMoney(unbilled.amount)}</span>)
          </button>
        )}
      </div>
    </div>
  );
}
