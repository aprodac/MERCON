import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, Copy, Pencil, Play, Plus, RefreshCw, RotateCcw, Square, XCircle,
  CircleDot, Flag, Truck, Ban, PackageCheck, UserPlus, ReceiptText, Users, Crown, ClipboardCheck, PenLine, ShieldAlert,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Chip } from '@/components/ui/chip';
import { memberLook, workSheetLook } from '@mercon/shared-types';
import { cn } from '@/lib/utils';
import { formatInDeploymentTz, localDateTimeToUtcIso, useDeploymentTimezone } from '@/lib/datetime';
import {
  jobOrderService,
  RATE_UNIT_LABEL,
  unitsText,
  type JobOrder,
  type JobOrderLine,
  type JobOrderStatus,
  type JobOrderTrip,
  type JobOrderWork,
  type WorkUpdatePayload,
} from '@/services/jobOrderService';
import { vehicleService } from '@/services/vehicleService';
import AssignPanel from './AssignPanel';
import CrewSheet from './CrewSheet';
import TimesheetSheet from './TimesheetSheet';
import BillingPanel, { InvoiceBadge } from './BillingPanel';
import PartnerBillsPanel, { PartnerBillBadge } from './PartnerBillsPanel';
import { useModuleEnabled } from '@/components/auth/RequireModule';
import type { VehicleLite } from './DriverPicks';
import { AttentionChips, CUE_TONE, MarginText, OrderStatusPill, ProgressBar, ServiceBadge, TripStatusPill, WorkStatusPill, apiError, clashText, sar } from './orderUi';

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col min-w-0">
      <span className="text-[11px] font-semibold text-slate-500">{label}</span>
      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{children || '—'}</span>
    </div>
  );
}

const th = 'px-3 py-2 font-bold';

/** <input type="datetime-local"> value in the deployment's time zone, and back. */
const toLocalInput = (iso: string | null | undefined, tz: string) => (iso ? formatInDeploymentTz(iso, tz, "yyyy-MM-dd'T'HH:mm") : '');
const fromLocalInput = (v: string, tz: string) => {
  const [d, t] = v.split('T');
  return d && t ? localDateTimeToUtcIso(d, t.slice(0, 5), tz) : null;
};

/** Changes how many trips / machines / people a line asks for. */
function QuantityEditor({ order, line, onDone }: { order: JobOrder; line: JobOrderLine; onDone: (o: JobOrder, msg: string) => void }) {
  const [value, setValue] = useState(String(line.quantity));
  const [editing, setEditing] = useState(false);
  const noun = line.service === 'Transport' ? 'trips' : line.service === 'Equipment' ? 'machines' : 'people';
  const save = useMutation({
    mutationFn: () => jobOrderService.setLineQuantity(order.id, line.id, Number(value)),
    onSuccess: (res) => {
      setEditing(false);
      const created = (res.trips?.created.length ?? 0) + (res.trips?.work_created?.length ?? 0);
      const failed = res.trips?.failed ?? [];
      onDone(res.data, failed.length ? `Changed; ${failed[0].message}` : created ? `${created} added.` : `Now ${value} ${noun}.`);
    },
    onError: (err) => toast.error(apiError(err, `Could not change the ${noun}`)),
  });
  if (order.stored_status === 'Cancelled') return null;
  if (!editing) {
    return <button type="button" onClick={() => setEditing(true)} className="text-xs font-semibold text-brand hover:underline">Change {noun}</button>;
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <Input id={`qty-${line.id}`} aria-label={`Number of ${noun}`} type="number" min={1} max={line.service === 'Manpower' ? 500 : 50} value={value} onChange={(e) => setValue(e.target.value)} className="h-8 w-20" />
      <Button size="sm" className="h-8" disabled={save.isPending || !(Number(value) >= 1)} onClick={() => save.mutate()}>Save</Button>
      <Button size="sm" variant="ghost" className="h-8" onClick={() => { setEditing(false); setValue(String(line.quantity)); }}>Back</Button>
    </span>
  );
}

/** The finish / edit form under a piece of work. */
function WorkForm({ line, work, mode, tz, busy, onSubmit, onClose }: {
  line: JobOrderLine; work: JobOrderWork; mode: 'finish' | 'edit'; tz: string; busy: boolean;
  onSubmit: (p: WorkUpdatePayload) => void; onClose: () => void;
}) {
  const nowLocal = formatInDeploymentTz(new Date(), tz, "yyyy-MM-dd'T'HH:mm");
  const [start, setStart] = useState(toLocalInput(work.actual_start ?? work.planned_start, tz));
  const [end, setEnd] = useState(toLocalInput(work.actual_end, tz) || (mode === 'finish' ? nowLocal : ''));
  const [units, setUnits] = useState(work.actual_units != null ? String(work.actual_units) : '');
  const [label, setLabel] = useState(work.resource_label ?? '');
  const [operator, setOperator] = useState(work.operator_name ?? '');
  const [reference, setReference] = useState(work.reference ?? '');
  const [headcount, setHeadcount] = useState(String(work.headcount));
  const isCrew = line.service === 'Manpower';
  // Signed timesheets decide the bill; the typed units are then not used.
  const fromSheets = work.timesheet?.units != null;

  // What the times work out to, as a hint next to the billable units
  const s = fromLocalInput(start, tz);
  const e = fromLocalInput(end, tz);
  const hours = s && e ? (Date.parse(e) - Date.parse(s)) / 3_600_000 : null;
  const fromTimes = hours == null || hours <= 0 ? null
    : line.rate_unit === 'Hour' ? Math.round(hours * 4) / 4
      : line.rate_unit === 'Day' ? Math.max(1, Math.ceil(hours / 24 - 1e-9)) : 1;

  const submit = () => onSubmit({
    ...(mode === 'finish' ? { action: 'finish' as const } : {}),
    ...(start ? { actual_start: s } : {}),
    ...(end ? { actual_end: e } : {}),
    ...(units.trim() !== '' && line.rate_unit !== 'Job' && !fromSheets ? { actual_units: Number(units) } : {}),
    resource_label: label.trim() || null,
    operator_name: operator.trim() || null,
    reference: reference.trim() || null,
    ...(isCrew && Number(headcount) >= 1 ? { headcount: Number(headcount) } : {}),
  });

  return (
    <div className="grid grid-cols-2 lg:grid-cols-6 gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3">
      <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-500">{isCrew ? 'Crew lead / name' : 'Machine (plate / no.)'}
        <Input id={`wl-${work.id}`} value={label} onChange={(x) => setLabel(x.target.value)} className="h-9" /></label>
      <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-500">{isCrew ? 'Supervisor' : 'Operator'}
        <Input id={`wo-${work.id}`} value={operator} onChange={(x) => setOperator(x.target.value)} className="h-9" /></label>
      {isCrew && (
        <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-500">People
          <Input id={`wh-${work.id}`} type="number" min={1} value={headcount} onChange={(x) => setHeadcount(x.target.value)} className="h-9" /></label>
      )}
      <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-500">Started
        <Input id={`ws-${work.id}`} type="datetime-local" value={start} max={nowLocal} onChange={(x) => setStart(x.target.value)} className="h-9" /></label>
      <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-500">Finished
        <Input id={`we-${work.id}`} type="datetime-local" value={end} max={nowLocal} onChange={(x) => setEnd(x.target.value)} className="h-9" /></label>
      {line.rate_unit !== 'Job' && fromSheets && (
        <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-500">Billable {line.rate_unit === 'Hour' ? 'hours' : 'days'}
          <span className="h-9 flex items-center text-sm font-bold text-emerald-700 dark:text-emerald-400">{work.timesheet!.units} · signed</span></div>
      )}
      {line.rate_unit !== 'Job' && !fromSheets && (
        <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-500">Billable {line.rate_unit === 'Hour' ? 'hours' : 'days'}
          <Input id={`wu-${work.id}`} type="number" min={0} step={line.rate_unit === 'Hour' ? '0.25' : '1'} value={units} onChange={(x) => setUnits(x.target.value)}
            placeholder={fromTimes != null ? String(fromTimes) : String(line.planned_units ?? '')} className="h-9" /></label>
      )}
      <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-500">Timesheet / ref.
        <Input id={`wr-${work.id}`} value={reference} onChange={(x) => setReference(x.target.value)} className="h-9" /></label>
      <div className="col-span-2 lg:col-span-6 flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={busy || (mode === 'finish' && !end)} onClick={submit}>{mode === 'finish' ? 'Mark done' : 'Save'}</Button>
        <Button size="sm" variant="ghost" onClick={onClose}>Back</Button>
        {line.rate_unit !== 'Job' && fromSheets && <span className="text-xs text-slate-500">Billed from the signed timesheets ({work.timesheet!.days_signed} day{work.timesheet!.days_signed === 1 ? '' : 's'}).</span>}
        {line.rate_unit !== 'Job' && !fromSheets && (
          <span className="text-xs text-slate-500">
            {units.trim() === '' ? `Leave billable ${line.rate_unit === 'Hour' ? 'hours' : 'days'} empty to use ${fromTimes != null ? `the times (${fromTimes})` : `the plan (${line.planned_units})`}.` : ''}
          </span>
        )}
      </div>
    </div>
  );
}

function WorkTable({ order, line, tz, onChange }: { order: JobOrder; line: JobOrderLine; tz: string; onChange: (o: JobOrder, msg?: string) => void }) {
  const [form, setForm] = useState<{ id: string; mode: 'finish' | 'edit' } | null>(null);
  const [crewFor, setCrewFor] = useState<string | null>(null);
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  const confirmed = order.stored_status === 'Confirmed';
  const act = useMutation({
    mutationFn: ({ work, payload }: { work: JobOrderWork; payload: WorkUpdatePayload }) => jobOrderService.updateWork(order.id, work.id, payload),
    onSuccess: (o, { payload }) => {
      setForm(null);
      onChange(o, payload.action === 'start' ? 'Started.' : payload.action === 'finish' ? 'Marked done.' : payload.action === 'cancel' ? 'Cancelled.' : payload.action === 'reopen' ? 'Reopened.' : 'Saved.');
    },
    onError: (err) => toast.error(apiError(err, 'Could not update the work')),
  });
  const add = useMutation({
    mutationFn: () => jobOrderService.addWork(order.id, line.id),
    onSuccess: (o) => onChange(o, line.service === 'Equipment' ? 'Machine added.' : 'Shift added.'),
    onError: (err) => toast.error(apiError(err, 'Could not add it')),
  });
  const dt = (v: string | null | undefined) => (v ? formatInDeploymentTz(v, tz, 'dd MMM HH:mm') : '—');
  const works = line.works ?? [];
  const isCrew = line.service === 'Manpower';

  if (!works.length) {
    return <p className="px-4 py-3 text-xs text-slate-500">{order.stored_status === 'Draft' ? `${isCrew ? `A crew of ${line.quantity}` : `${line.quantity} machine${line.quantity === 1 ? '' : 's'}`} will be listed here once the order is confirmed.` : 'Nothing listed.'}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-100 dark:border-slate-800">
            <th className={th}>{isCrew ? 'Crew' : 'Machine'}</th>
            <th className={th}>Planned</th>
            <th className={th}>Started</th>
            <th className={th}>Finished</th>
            <th className={cn(th, 'text-right')}>Billed</th>
            <th className={cn(th, 'text-right')}>Price</th>
            <th className={cn(th, 'text-right')}>Cost</th>
            <th className={th}>Status</th>
            <th className={th}><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {works.map((w) => (
            <FragmentRow key={w.id}>
              <tr className={cn('border-b border-slate-100 dark:border-slate-800', w.status === 'Cancelled' && 'opacity-60')}>
                <td className="px-3 py-2">
                  <div className="font-semibold">{w.resource_label || `${isCrew ? 'Crew' : line.resource_type ?? 'Machine'} ${w.work_no}`}</div>
                  <div className="text-xs text-slate-500">
                    {isCrew ? `${w.headcount} people` : w.operator_name ? `Operator ${w.operator_name}` : ''}
                    {isCrew && w.operator_name ? ` · ${w.operator_name}` : ''}
                    {w.reference ? ` · ${w.reference}` : ''}
                  </div>
                  <CrewChips work={w} isCrew={isCrew} onName={() => setCrewFor(w.id)} />
                  {!!w.timesheet?.days_open && w.status !== 'Cancelled' && (
                    <Chip tone="warning" size="sm" icon={PenLine} className="mt-1" onClick={() => setSheetFor(w.id)} role="button" title="Open the timesheets to get the client's signature">
                      {workSheetLook(w.timesheet, line.rate_unit)!.label}
                    </Chip>
                  )}
                </td>
                <td className="px-3 py-2 tabular-nums whitespace-nowrap">{dt(w.planned_start)}</td>
                <td className="px-3 py-2 tabular-nums whitespace-nowrap">{dt(w.actual_start)}</td>
                <td className="px-3 py-2 tabular-nums whitespace-nowrap">{dt(w.actual_end)}</td>
                <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                  {w.timesheet?.units != null
                    ? <span title={w.timesheet.people.map((p) => `${p.name}: ${p.units}`).join(', ')} className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400"><ClipboardCheck className="h-3.5 w-3.5" />{line.rate_unit === 'Hour' ? `${w.timesheet.units} h` : `${w.timesheet.units} person-day${w.timesheet.units === 1 ? '' : 's'}`}</span>
                    : <>{unitsText(line.rate_unit, w.billed_units)}{isCrew && line.rate_unit !== 'Job' ? ` × ${w.headcount}` : ''}</>}
                </td>
                <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{sar(w.price)}</td>
                <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{sar(w.cost)}</td>
                <td className="px-3 py-2"><span className="inline-flex flex-wrap items-center gap-1"><WorkStatusPill status={w.status} late={w.late} />{w.invoice && <InvoiceBadge invoice={w.invoice} />}{w.partner_bill && <PartnerBillBadge bill={w.partner_bill} />}</span></td>
                <td className="px-3 py-2">
                  {confirmed && (
                    <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                      {w.status === 'Planned' && <Button size="sm" variant="outline" className="h-7 gap-1" disabled={act.isPending} onClick={() => act.mutate({ work: w, payload: { action: 'start' } })}><Play className="h-3.5 w-3.5" /> Start</Button>}
                      {(w.status === 'Planned' || w.status === 'InProgress') && <Button size="sm" className="h-7 gap-1" onClick={() => setForm({ id: w.id, mode: 'finish' })}><Square className="h-3.5 w-3.5" /> Finish</Button>}
                      {w.status !== 'Cancelled' && line.rate_unit !== 'Job' && <Button size="sm" variant="ghost" className="h-7 gap-1 px-2" aria-label="Timesheets" title="Daily timesheets and the client's sign-off" onClick={() => setSheetFor(w.id)}><ClipboardCheck className="h-3.5 w-3.5" />Hours</Button>}
                      {w.status !== 'Cancelled' && <Button size="sm" variant="ghost" className="h-7 gap-1 px-2" aria-label={isCrew ? 'Name the crew' : 'Name the operator'} title={isCrew ? 'Name the crew' : 'Name the operator'} onClick={() => setCrewFor(w.id)}><Users className="h-3.5 w-3.5" />{isCrew ? 'Crew' : 'Operator'}</Button>}
                      {w.status !== 'Cancelled' && <Button size="sm" variant="ghost" className="h-7 px-2" aria-label="Edit" onClick={() => setForm({ id: w.id, mode: 'edit' })}><Pencil className="h-3.5 w-3.5" /></Button>}
                      {(w.status === 'Planned' || w.status === 'InProgress') && <Button size="sm" variant="ghost" className="h-7 px-2 text-rose-600" aria-label="Cancel" disabled={act.isPending} onClick={() => act.mutate({ work: w, payload: { action: 'cancel' } })}><XCircle className="h-3.5 w-3.5" /></Button>}
                      {(w.status === 'Done' || w.status === 'Cancelled') && !w.invoice && <Button size="sm" variant="ghost" className="h-7 gap-1" disabled={act.isPending} onClick={() => act.mutate({ work: w, payload: { action: 'reopen' } })}><RotateCcw className="h-3.5 w-3.5" /> Reopen</Button>}
                    </div>
                  )}
                </td>
              </tr>
              {form?.id === w.id && (
                <tr className="border-b border-slate-100 dark:border-slate-800">
                  <td colSpan={9} className="px-3 py-2">
                    <WorkForm line={line} work={w} mode={form.mode} tz={tz} busy={act.isPending} onClose={() => setForm(null)} onSubmit={(payload) => act.mutate({ work: w, payload })} />
                  </td>
                </tr>
              )}
            </FragmentRow>
          ))}
        </tbody>
      </table>
      <TimesheetSheet order={order} work={works.find((w) => w.id === sheetFor) ?? null} onClose={() => setSheetFor(null)} onChange={(o, msg) => onChange(o, msg)} />
      <CrewSheet order={order} line={line} work={works.find((w) => w.id === crewFor) ?? null} onClose={() => setCrewFor(null)}
        onSaved={(o, msg) => { setCrewFor(null); onChange(o, msg); }} />
      {confirmed && (
        <div className="px-3 py-2">
          <Button size="sm" variant="ghost" className="gap-1" disabled={add.isPending} onClick={() => add.mutate()}>
            <Plus className="h-3.5 w-3.5" /> {line.service === 'Equipment' ? 'Add a machine' : 'Add a shift'}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * The named crew (lead first, with a crown), each person in their state's colour (memberLook:
 * Iqama expired red, double-booked amber, a partner's violet, our own grey), and how many are still
 * to name — that chip opens the crew sheet.
 */
function CrewChips({ work, isCrew, onName }: { work: JobOrderWork; isCrew: boolean; onName: () => void }) {
  const members = work.members ?? [];
  const open = isCrew && work.status !== 'Cancelled' ? Math.max(0, work.headcount - members.length) : 0;
  if (!members.length && !open) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {members.map((m) => {
        const look = memberLook(m);
        const why = look.cue === 'bad' || look.cue === 'warn' ? (m.clashes.length && look.cue === 'warn' ? `Also on ${clashText(m.clashes[0])}` : look.label) : m.role ?? m.trade ?? undefined;
        return (
          <Chip key={m.id} tone={CUE_TONE[look.cue]} size="sm" title={why} className={cn(m.unavailable && 'line-through opacity-70')}
            icon={look.cue === 'bad' ? ShieldAlert : look.cue === 'warn' ? AlertTriangle : m.is_lead ? Crown : undefined}>
            {m.name}{m.is_lead && (look.cue === 'bad' || look.cue === 'warn') ? ' · lead' : ''}
          </Chip>
        );
      })}
      {open > 0 && (
        <Chip tone="warning" variant="outline" size="sm" icon={UserPlus} onClick={onName} role="button" className="border-dashed">
          {members.length ? `+${open} to name` : `${open} to name`}
        </Chip>
      )}
    </div>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

const ASSIGNABLE = ['Draft', 'Scheduled'];

function TripTable({ order, line, tz, vehicles, onChange }: { order: JobOrder; line: JobOrderLine; tz: string; vehicles: VehicleLite[]; onChange: (o: JobOrder) => void }) {
  const dt = (v: string | null | undefined) => (v ? formatInDeploymentTz(v, tz, 'dd MMM HH:mm') : '—');
  const trips = line.trips ?? [];
  const [panel, setPanel] = useState<{ key: string; trips: JobOrderTrip[] } | null>(null);
  const canAssign = (t: JobOrderTrip) => order.stored_status === 'Confirmed' && !t.is_third_party && ASSIGNABLE.includes(t.status);
  const waiting = trips.filter((t) => canAssign(t) && !t.driver);
  if (!trips.length) {
    const picks = line.assignments ?? [];
    return (
      <div className="px-4 py-3 flex flex-col gap-1 text-xs text-slate-500">
        <p>The {line.quantity} trip{line.quantity === 1 ? '' : 's'} will be created when the order is confirmed.</p>
        {line.fulfilment === 'OwnFleet' && (
          <ul className="flex flex-col gap-0.5">
            {Array.from({ length: line.quantity }, (_, i) => {
              const a = picks[i];
              const start = line.planned_start ? new Date(Date.parse(line.planned_start) + i * line.interval_hours * 3_600_000).toISOString() : null;
              return (
                <li key={i} className="tabular-nums">
                  Trip {i + 1} · {dt(start)} · {a?.driver_name ? <span className="font-semibold text-slate-700 dark:text-slate-200">{a.driver_name}{a.vehicle_plate ? ` · ${a.vehicle_plate}` : ''}{a.co_driver_name ? ` + ${a.co_driver_name}` : ''}</span> : 'dispatch picks the driver'}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }
  const panelFor = (key: string, list: JobOrderTrip[]) => (
    <AssignPanel order={order} line={line} trips={list} vehicles={vehicles} onDone={onChange} onClose={() => setPanel(null)} />
  );
  return (
    <div className="overflow-x-auto">
      {waiting.length > 1 && panel?.key !== 'all' && (
        <div className="px-3 pt-2">
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setPanel({ key: 'all', trips: waiting })}>
            <UserPlus className="h-3.5 w-3.5" /> One driver for the {waiting.length} trips without one
          </Button>
        </div>
      )}
      {panel?.key === 'all' && <div className="px-3 pt-2">{panelFor('all', panel.trips)}</div>}
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-100 dark:border-slate-800">
            <th className={th}>Trip</th><th className={th}>Driver · truck</th><th className={th}>Planned start</th><th className={th}>Arrived</th><th className={th}>Unloaded</th>
            <th className={cn(th, 'text-right')}>Price</th><th className={cn(th, 'text-right')}>Cost</th><th className={th}>Status</th>
          </tr>
        </thead>
        <tbody>
          {trips.map((t) => (
            <FragmentRow key={t.id}>
            <tr className="border-b border-slate-100 dark:border-slate-800">
              <td className="px-3 py-2"><Link to={`/trips/${t.id}`} className="font-mono font-semibold hover:text-brand">{t.ref_id ?? 'Trip'}</Link></td>
              <td className="px-3 py-2">
                {t.is_third_party
                  ? <span className="text-slate-600 dark:text-slate-300">{t.partner?.name ?? 'Partner'}{t.partner?.driver ? ` · ${t.partner.driver}` : ''}{t.partner?.plate ? ` · ${t.partner.plate}` : ''}</span>
                  : t.driver
                    ? (
                      <span className="inline-flex items-center gap-2">
                        <span>{t.driver.name}{t.vehicle ? ` · ${t.vehicle.plate}` : ''}</span>
                        {canAssign(t) && panel?.key !== t.id && (
                          <button type="button" className="text-xs font-semibold text-brand hover:underline" onClick={() => setPanel({ key: t.id, trips: [t] })}>Change</button>
                        )}
                      </span>
                    )
                    : canAssign(t)
                      ? (
                        <button type="button" onClick={() => setPanel({ key: t.id, trips: [t] })}
                          className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-semibold hover:underline">
                          <AlertTriangle className="h-3.5 w-3.5" /> Assign a driver{t.vehicle ? ` · ${t.vehicle.plate}` : ''}
                        </button>
                      )
                      : <span className="text-slate-500">No driver{t.vehicle ? ` · ${t.vehicle.plate}` : ''}</span>}
              </td>
              <td className="px-3 py-2 tabular-nums whitespace-nowrap">{dt(t.planned_start)}</td>
              <td className="px-3 py-2 tabular-nums whitespace-nowrap">{dt(t.arrived_at)}</td>
              <td className="px-3 py-2 tabular-nums whitespace-nowrap">{dt(t.unloaded_at)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{sar(t.price)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{sar(t.cost)}</td>
              <td className="px-3 py-2"><span className="inline-flex flex-wrap items-center gap-1"><TripStatusPill status={t.status} />{t.invoice && <InvoiceBadge invoice={t.invoice} />}</span></td>
            </tr>
            {panel?.key === t.id && (
              <tr className="border-b border-slate-100 dark:border-slate-800"><td colSpan={8} className="px-3 py-2">{panelFor(t.id, panel.trips)}</td></tr>
            )}
            </FragmentRow>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const TIMELINE_ICON: Record<string, typeof CircleDot> = {
  created: CircleDot, confirmed: CheckCircle2, cancelled: Ban, trip_started: Truck, trip_done: PackageCheck,
  work_started: Play, work_done: Flag, work_cancelled: XCircle,
};

export default function OrderDetailsPage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const tz = useDeploymentTimezone();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'services' | 'billing' | 'timeline'>('services');
  const invoicesOn = useModuleEnabled('invoices');
  // Partners' bills (equipment / manpower they supplied) live in Finance → Bills.
  const financeOn = useModuleEnabled('finance');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const { data: order, isLoading, isError } = useQuery({ queryKey: ['job-order', id], queryFn: () => jobOrderService.get(id) });
  const { data: vehiclesRes } = useQuery({ queryKey: ['vehicles', 'order-picker'], queryFn: () => vehicleService.getAll({ per_page: 500 }), staleTime: 60_000 });
  const vehicles: VehicleLite[] = ((vehiclesRes as any)?.data ?? []).map((v: any) => ({ id: v.id, plate_number: v.plate_number, asset_type: v.asset_type, status: v.status }));

  const refresh = (o: JobOrder, msg?: string) => {
    queryClient.setQueryData(['job-order', id], o);
    queryClient.invalidateQueries({ queryKey: ['job-orders'] });
    queryClient.invalidateQueries({ queryKey: ['trips'] });
    if (msg) toast.success(msg);
  };

  const confirm = useMutation({
    mutationFn: () => jobOrderService.confirm(order!.id),
    onSuccess: (res) => {
      const trips = res.trips?.created.length ?? 0;
      const work = res.trips?.work_created?.length ?? 0;
      const failed = res.trips?.failed ?? [];
      refresh(res.data);
      const made = [trips ? `${trips} trip${trips === 1 ? '' : 's'}` : '', work ? `${work} work entr${work === 1 ? 'y' : 'ies'}` : ''].filter(Boolean).join(' and ');
      const unassigned = res.trips?.unassigned ?? [];
      if (failed.length) toast.warning(`${made || 'Nothing'} created. Service ${failed[0].line_no}, trip ${failed[0].trip_number}: ${failed[0].message}`);
      else toast.success(made ? `${made} created.` : 'Everything already exists.');
      if (unassigned.length) toast.warning(`${unassigned.map((u) => u.ref_id ?? `Trip ${u.trip_number}`).join(', ')} created without the picked driver: ${unassigned[0].message}`, { duration: 10_000 });
    },
    onError: (err) => toast.error(apiError(err, 'Could not confirm the order')),
  });
  const cancel = useMutation({
    mutationFn: () => jobOrderService.cancel(order!.id, cancelReason.trim()),
    onSuccess: (o) => { setCancelOpen(false); refresh(o, `${o.ref_id} cancelled.`); },
    onError: (err) => toast.error(apiError(err, 'Could not cancel the order')),
  });
  const repeat = useMutation({
    mutationFn: () => jobOrderService.duplicate(order!.id),
    onSuccess: (o) => {
      queryClient.invalidateQueries({ queryKey: ['job-orders'] });
      toast.success(`${o.ref_id} created as a draft. Check the dates, then confirm.`);
      navigate(`/orders/${o.ref_id}/edit`);
    },
    onError: (err) => toast.error(apiError(err, 'Could not repeat the order')),
  });

  const dt = (v: string | null | undefined, f = 'dd MMM HH:mm') => (v ? formatInDeploymentTz(v, tz, f) : '—');

  if (isLoading) {
    return (
      <DashboardLayout active="/orders" title="Order">
        <div className="px-6 py-6 flex flex-col gap-4">{[120, 90, 260].map((h) => <div key={h} className="rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" style={{ height: h }} />)}</div>
      </DashboardLayout>
    );
  }
  if (isError || !order) {
    return (
      <DashboardLayout active="/orders" title="Order">
        <div className="px-6 py-16 text-center">
          <p className="font-semibold text-slate-800 dark:text-slate-100">Order not found</p>
          <Link to="/orders" className="text-sm font-semibold text-brand hover:underline">Back to orders</Link>
        </div>
      </DashboardLayout>
    );
  }

  const isDraft = order.stored_status === 'Draft';
  const isCancelled = order.stored_status === 'Cancelled';
  const m = order.money;
  const costParts = [
    m.driver_pay ? `Drivers ${sar(m.driver_pay)}` : '',
    m.subcontract ? `Partners ${sar(m.subcontract)}` : '',
    m.operating ? `Own equipment & crews ${sar(m.operating)}` : '',
    m.expenses ? `Expenses ${sar(m.expenses)}` : '',
  ].filter(Boolean);

  return (
    <DashboardLayout active="/orders" title={order.ref_id}>
      <div className="px-4 sm:px-6 pb-10 w-full flex flex-col gap-5 animate-fade-in">
        <Link to="/orders" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-brand w-fit">
          <ArrowLeft className="h-3.5 w-3.5" /> Orders
        </Link>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap gap-4 justify-between">
          <div className="flex flex-col gap-3 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-mono text-2xl font-extrabold text-slate-900 dark:text-slate-50">{order.ref_id}</h1>
              <OrderStatusPill status={order.status as JobOrderStatus} />
              {order.services.map((s) => <ServiceBadge key={s} service={s} compact />)}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-6 gap-y-2">
              <Meta label="Customer">{order.customer.name}</Meta>
              <Meta label="Requested by">{order.requested_by}</Meta>
              <Meta label="Division">{order.division}</Meta>
              <Meta label="Their reference"><span className="font-mono">{order.customer_reference ?? '—'}</span></Meta>
              <Meta label="Order date">{dt(order.order_date, 'dd MMM yyyy')}</Meta>
              <Meta label="Needed by"><span className={cn(order.attention.overdue && 'text-rose-600 dark:text-rose-400')}>{order.needed_by ? dt(order.needed_by, 'dd MMM yyyy') : '—'}</span></Meta>
            </div>
            {order.notes && <p className="text-sm text-slate-600 dark:text-slate-300 max-w-3xl">{order.notes}</p>}
            {isCancelled && <p className="text-sm text-rose-700 dark:text-rose-300">Cancelled {dt(order.cancelled_at, 'dd MMM yyyy')}{order.cancel_reason ? `: ${order.cancel_reason}` : ''}</p>}
          </div>
          <div className="flex flex-wrap items-start gap-2">
            {isDraft && (
              <>
                <Button variant="outline" className="gap-1.5" onClick={() => navigate(`/orders/${order.ref_id}/edit`)}><Pencil className="h-4 w-4" /> Edit</Button>
                <Button className="gap-1.5" disabled={confirm.isPending} onClick={() => confirm.mutate()}>
                  <CheckCircle2 className="h-4 w-4" /> {confirm.isPending ? 'Confirming…' : 'Confirm order'}
                </Button>
              </>
            )}
            {!isDraft && !isCancelled && order.progress.missing > 0 && (
              <Button className="gap-1.5" disabled={confirm.isPending} onClick={() => confirm.mutate()}>
                <RefreshCw className="h-4 w-4" /> Create the {order.progress.missing} missing
              </Button>
            )}
            {invoicesOn && !isDraft && order.billing.to_bill_count > 0 && (
              <Button className="gap-1.5" onClick={() => setTab('billing')}>
                <ReceiptText className="h-4 w-4" /> Bill {sar(order.billing.to_bill_amount)}
              </Button>
            )}
            <Button variant="outline" className="gap-1.5" disabled={repeat.isPending} onClick={() => repeat.mutate()}><Copy className="h-4 w-4" /> Repeat order</Button>
            {!isCancelled && order.status !== 'Completed' && (
              <Button variant="outline" className="gap-1.5 text-rose-600 hover:text-rose-700" onClick={() => setCancelOpen((v) => !v)}>
                <XCircle className="h-4 w-4" /> Cancel
              </Button>
            )}
          </div>
          {(order.needs_attention || !!order.attention.crew_clashes || !!order.attention.unsigned_days) && !isCancelled && (
            <div className="w-full flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4" /> <span className="font-semibold">Needs attention:</span> <AttentionChips attention={order.attention} />
            </div>
          )}
          {cancelOpen && (
            <div className="w-full rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/60 dark:bg-rose-950/30 p-3 flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[220px] flex flex-col gap-1">
                <label htmlFor="cancel-reason" className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                  {isDraft ? 'Cancel this draft?' : 'Cancel the order, with its trips and work that haven\'t started?'}
                </label>
                <Input id="cancel-reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Reason (optional)" />
              </div>
              <Button variant="destructive" disabled={cancel.isPending} onClick={() => cancel.mutate()}>{cancel.isPending ? 'Cancelling…' : 'Cancel order'}</Button>
              <Button variant="ghost" onClick={() => setCancelOpen(false)}>Keep it</Button>
            </div>
          )}
        </section>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-slate-500">Progress</span>
            <span className="text-xl font-extrabold tabular-nums">{isDraft ? `${order.progress.wanted} planned` : `${order.progress.done} of ${order.progress.wanted} done`}</span>
            {!isDraft && <ProgressBar done={order.progress.done} started={order.progress.started} wanted={order.progress.wanted} />}
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
            <div className="text-xs font-semibold text-slate-500">{isDraft ? 'Expected price' : 'Price'}</div>
            <div className="text-xl font-extrabold tabular-nums">{sar(m.price)}</div>
            {!isDraft && Math.abs(order.planned.price - m.price) > 0.5 && <div className="text-[11px] text-slate-500 tabular-nums">Planned {sar(order.planned.price)}</div>}
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
            <div className="text-xs font-semibold text-slate-500">{isDraft ? 'Expected cost' : 'Cost'}</div>
            <div className="text-xl font-extrabold tabular-nums">{sar(m.cost)}</div>
            {costParts.length > 0 && <div className="text-[11px] text-slate-500 tabular-nums">{costParts.join(' · ')}</div>}
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
            <div className="text-xs font-semibold text-slate-500">Margin</div>
            <div className="text-xl"><MarginText margin={m.margin} pct={m.margin_pct} className="font-extrabold" /></div>
            {!isDraft && <div className="text-[11px] text-slate-500 tabular-nums">Planned {sar(order.planned.margin)}</div>}
          </div>
        </div>

        <div className="flex gap-5 border-b border-slate-200 dark:border-slate-800 text-sm" role="tablist">
          {(invoicesOn || financeOn ? (['services', 'billing', 'timeline'] as const) : (['services', 'timeline'] as const)).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={cn('pb-2 font-semibold border-b-2 -mb-px', tab === t ? 'border-brand text-brand' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200')}>
              {t === 'services' ? `Services (${order.lines.length})`
                : t === 'billing' ? <>Billing ({order.billing.invoices.length}){invoicesOn && order.billing.to_bill_count > 0 && <span className="ml-1.5 rounded-full bg-brand px-1.5 text-[10px] text-white tabular-nums">{order.billing.to_bill_count}</span>}{financeOn && !!order.partner_billing?.to_bill_count && <span title="Partner work to bill" className="ml-1 rounded-full bg-violet-600 px-1.5 text-[10px] text-white tabular-nums">{order.partner_billing.to_bill_count}</span>}</>
                  : `Timeline (${order.timeline?.length ?? 0})`}
            </button>
          ))}
        </div>

        {tab === 'billing' && (invoicesOn || financeOn) ? (
          <div className="flex flex-col gap-6">
            {invoicesOn && <BillingPanel order={order} tz={tz} onChange={(o) => refresh(o)} />}
            {financeOn && <PartnerBillsPanel order={order} onChange={(o) => refresh(o)} />}
          </div>
        ) : tab === 'services' ? (
          <div className="flex flex-col gap-4">
            {order.lines.map((l) => {
              const lm = isDraft ? l.planned : l.actual;
              const what = l.service === 'Transport'
                ? `${l.quantity} × ${l.vehicle_type || 'truck'}${l.line_type ? ` · ${l.line_type}` : ''}`
                : `${l.quantity} × ${l.resource_type ?? l.service} · ${unitsText(l.rate_unit, l.planned_units)}${l.service === 'Manpower' ? ' each' : ''}`;
              return (
                <section key={l.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <header className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30">
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold tabular-nums text-slate-400">{l.line_no}</span>
                        <ServiceBadge service={l.service} />
                        <span className="font-semibold">{what}</span>
                      </div>
                      <div className="text-xs text-slate-500">
                        {l.route ?? (l.service === 'Transport' ? '—' : 'No site set')}
                        {l.quotation ? ` · Quotation ${l.quotation.number != null ? `#${l.quotation.number}` : l.quotation.name}` : ''}
                        {' · '}{l.fulfilment === 'ThirdParty' ? `Partner${l.provider ? `: ${l.provider.name}` : ''}` : l.service === 'Transport' ? 'Own fleet' : 'Our own'}
                        {l.unit_price != null ? ` · ${sar(l.unit_price)} a ${l.service === 'Manpower' ? 'person a ' : ''}${RATE_UNIT_LABEL[l.rate_unit]}` : ''}
                        {l.notes ? ` · ${l.notes}` : ''}
                      </div>
                      {(l.catalogue || l.specs.length > 0) && (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          {l.catalogue && <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-semibold text-slate-700 dark:text-slate-200">{l.catalogue.service} · {l.catalogue.type}</span>}
                          {l.specs.filter((x) => x.value !== null && x.value !== '' && !(x.type === 'yesno' && x.value === false)).map((x) => (
                            <span key={x.key} className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-slate-600 dark:text-slate-300">
                              {x.label}: <b className="font-semibold text-slate-800 dark:text-slate-100">{x.type === 'yesno' ? 'Yes' : `${typeof x.value === 'number' ? x.value.toLocaleString('en-US') : x.value}${x.unit ? ` ${x.unit}` : ''}`}</b>
                            </span>
                          ))}
                        </div>
                      )}
                      {!isDraft && (
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          <span className="tabular-nums text-slate-600 dark:text-slate-300">{l.progress.done} of {l.progress.wanted} done{l.progress.missing ? ` · ${l.progress.missing} not created` : ''}</span>
                          {l.needs_driver > 0 && <span className="font-semibold text-amber-700 dark:text-amber-300">{l.needs_driver} need{l.needs_driver === 1 ? 's' : ''} a driver</span>}
                          <QuantityEditor order={order} line={l} onDone={(o, msg) => refresh(o, msg)} />
                        </div>
                      )}
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="font-bold">{sar(lm.price)}</div>
                      <div className="text-xs text-slate-500">cost {sar(lm.cost)}</div>
                      <MarginText margin={lm.margin} pct={lm.margin_pct} className="text-xs" />
                    </div>
                  </header>
                  {l.service === 'Transport' ? <TripTable order={order} line={l} tz={tz} vehicles={vehicles} onChange={(o) => refresh(o)} /> : <WorkTable order={order} line={l} tz={tz} onChange={refresh} />}
                </section>
              );
            })}
            {isDraft && <p className="text-xs text-slate-500">Nothing goes out until the order is confirmed.</p>}
          </div>
        ) : (
          <ol className="relative flex flex-col gap-3 border-l border-slate-200 dark:border-slate-800 ml-3 pl-5">
            {(order.timeline ?? []).map((e, i) => {
              const Icon = TIMELINE_ICON[e.kind] ?? CircleDot;
              return (
                <li key={`${e.at}-${i}`} className="relative">
                  <span className="absolute -left-[31px] top-0.5 grid h-5 w-5 place-items-center rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <Icon className="h-3 w-3 text-slate-500" />
                  </span>
                  <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">{e.text}</div>
                  <div className="text-xs text-slate-500 tabular-nums">{dt(e.at, 'dd MMM yyyy, HH:mm')}</div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </DashboardLayout>
  );
}
