import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowDown, ArrowLeft, ArrowUp, ListChecks, Plus, Sparkles, Trash2 } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  FIELD_TYPE_LABEL,
  serviceCatalogueService as api,
  type CatalogueField,
  type CatalogueService,
  type CatalogueType,
  type FieldType,
} from '@/services/serviceCatalogueService';
import type { JobOrderService } from '@/services/jobOrderService';
import { ServiceBadge, SERVICE_META, apiError, sar } from './orderUi';

const KIND_HELP: Record<JobOrderService, string> = {
  Transport: 'Run as trips (drivers, trucks, stops)',
  Equipment: 'Machines started and finished on site',
  Manpower: 'Crews started and finished on site',
};

const selectCls = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';
const labelCls = 'text-[11px] font-semibold text-slate-500 dark:text-slate-400';

interface FieldDraft { key?: string; label: string; type: FieldType; options: string; unit: string; required: boolean }
interface TypeDraft {
  id?: string;
  name: string;
  description: string;
  rate_unit: '' | 'Hour' | 'Day' | 'Job';
  planned_units: string;
  unit_price: string;
  unit_cost: string;
  is_active: boolean;
  fields: FieldDraft[];
}

const n = (v: string) => (v.trim() === '' || isNaN(Number(v)) ? null : Number(v));
const toDraft = (t?: CatalogueType): TypeDraft => ({
  id: t?.id,
  name: t?.name ?? '',
  description: t?.description ?? '',
  rate_unit: (t?.rate_unit && t.rate_unit !== 'Trip' ? t.rate_unit : '') as TypeDraft['rate_unit'],
  planned_units: t?.planned_units != null ? String(t.planned_units) : '',
  unit_price: t?.unit_price != null ? String(t.unit_price) : '',
  unit_cost: t?.unit_cost != null ? String(t.unit_cost) : '',
  is_active: t?.is_active ?? true,
  fields: (t?.fields ?? []).map((f: CatalogueField) => ({ key: f.key, label: f.label, type: f.type, options: (f.options ?? []).join(', '), unit: f.unit ?? '', required: f.required })),
});

/** Orders → Service catalogue: what the company sells, its types and the questions each type asks on an order. */
export default function ServiceCataloguePage() {
  const queryClient = useQueryClient();
  const { data: services = [], isLoading } = useQuery({ queryKey: ['service-catalogue', 'all'], queryFn: () => api.list(true) });
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [typeDraft, setTypeDraft] = useState<TypeDraft | null>(null);
  const [newService, setNewService] = useState<{ name: string; kind: JobOrderService } | null>(null);

  const service = services.find((s) => s.id === serviceId) ?? services[0] ?? null;
  useEffect(() => { if (!serviceId && services[0]) setServiceId(services[0].id); }, [serviceId, services]);

  const saved = (list: CatalogueService[], msg: string) => {
    queryClient.setQueryData(['service-catalogue', 'all'], list);
    queryClient.invalidateQueries({ queryKey: ['service-catalogue'] });
    toast.success(msg);
  };
  const run = useMutation({
    mutationFn: async (job: { do: () => Promise<CatalogueService[]>; msg: string; after?: (l: CatalogueService[]) => void }) => ({ list: await job.do(), job }),
    onSuccess: ({ list, job }) => { saved(list, job.msg); job.after?.(list); },
    onError: (err) => toast.error(apiError(err, 'Could not save')),
  });

  const saveType = () => {
    if (!service || !typeDraft) return;
    const payload = {
      name: typeDraft.name.trim(),
      description: typeDraft.description.trim() || null,
      ...(service.kind !== 'Transport' ? { rate_unit: typeDraft.rate_unit || null, planned_units: typeDraft.rate_unit && typeDraft.rate_unit !== 'Job' ? n(typeDraft.planned_units) : null } : {}),
      unit_price: n(typeDraft.unit_price),
      unit_cost: n(typeDraft.unit_cost),
      is_active: typeDraft.is_active,
      fields: typeDraft.fields.filter((f) => f.label.trim()).map((f) => ({
        ...(f.key ? { key: f.key } : {}),
        label: f.label.trim(),
        type: f.type,
        ...(f.type === 'select' ? { options: f.options.split(',').map((o) => o.trim()).filter(Boolean) } : {}),
        ...(f.type === 'number' && f.unit.trim() ? { unit: f.unit.trim() } : {}),
        required: f.required,
      })),
    };
    run.mutate({
      do: () => (typeDraft.id ? api.updateType(typeDraft.id, payload) : api.createType(service.id, payload)),
      msg: `${payload.name} saved.`,
      after: () => setTypeDraft(null),
    });
  };

  const setField = (i: number, patch: Partial<FieldDraft>) => setTypeDraft((d) => d && ({ ...d, fields: d.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) }));
  const moveField = (i: number, dir: -1 | 1) => setTypeDraft((d) => {
    if (!d) return d;
    const j = i + dir;
    if (j < 0 || j >= d.fields.length) return d;
    const f = [...d.fields];
    [f[i], f[j]] = [f[j], f[i]];
    return { ...d, fields: f };
  });

  const counts = useMemo(() => ({ services: services.length, types: services.reduce((a, s) => a + s.types.length, 0) }), [services]);

  return (
    <DashboardLayout active="/orders" title="Service catalogue">
      <div className="px-4 sm:px-6 pb-10 w-full flex flex-col gap-5 animate-fade-in">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <Link to="/orders" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-brand"><ArrowLeft className="h-3.5 w-3.5" /> Orders</Link>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">Service catalogue</h1>
            <p className="text-sm text-slate-500">What you sell, its types and default prices, and the questions each type asks on an order.</p>
          </div>
          <span className="text-sm text-slate-500 tabular-nums">{counts.services} services · {counts.types} types</span>
        </div>

        {!isLoading && services.length === 0 && !newService && (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center flex flex-col items-center gap-3">
            <ListChecks className="h-8 w-8 text-slate-300" />
            <p className="font-semibold text-slate-800 dark:text-slate-100">No services yet</p>
            <p className="text-sm text-slate-500 max-w-md">Start from the usual list (Transport, Crane, Forklift, Manpower, Packaging, Loading / unloading) and change it, or add your own.</p>
            <div className="flex gap-2">
              <Button className="gap-1.5" disabled={run.isPending} onClick={() => run.mutate({ do: api.starter, msg: 'Usual services added.' })}><Sparkles className="h-4 w-4" /> Add the usual services</Button>
              <Button variant="outline" className="gap-1.5" onClick={() => setNewService({ name: '', kind: 'Equipment' })}><Plus className="h-4 w-4" /> Add a service</Button>
            </div>
          </div>
        )}

        {(services.length > 0 || newService) && (
          <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] gap-5 items-start">
            <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 flex flex-col gap-1">
              {services.map((s) => {
                const M = SERVICE_META[s.kind];
                return (
                  <button key={s.id} type="button" onClick={() => { setServiceId(s.id); setTypeDraft(null); }}
                    className={cn('flex items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors', service?.id === s.id ? 'bg-brand/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800', !s.is_active && 'opacity-50')}>
                    <span className={cn('grid h-8 w-8 place-items-center rounded-lg', M.tile)}><M.Icon className="h-4 w-4" /></span>
                    <span className="flex-1 min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{s.name}</span>
                      <span className="block text-xs text-slate-500">{s.types.length} type{s.types.length === 1 ? '' : 's'}{s.is_active ? '' : ' · off'}</span>
                    </span>
                  </button>
                );
              })}
              {newService ? (
                <div className="flex flex-col gap-2 rounded-lg border border-slate-200 dark:border-slate-700 p-2">
                  <Input id="new-service-name" value={newService.name} onChange={(e) => setNewService({ ...newService, name: e.target.value })} placeholder="Service name, e.g. Courier" autoFocus />
                  <select id="new-service-kind" className={selectCls} value={newService.kind} onChange={(e) => setNewService({ ...newService, kind: e.target.value as JobOrderService })}>
                    {(['Transport', 'Equipment', 'Manpower'] as const).map((k) => <option key={k} value={k}>{k} — {KIND_HELP[k]}</option>)}
                  </select>
                  <div className="flex gap-2">
                    <Button size="sm" disabled={!newService.name.trim() || run.isPending}
                      onClick={() => run.mutate({
                        do: () => api.createService({ name: newService.name.trim(), kind: newService.kind, own_allowed: true, partner_allowed: true }),
                        msg: `${newService.name.trim()} added.`,
                        after: (l) => { const s = l.find((x) => x.name === newService.name.trim()); if (s) setServiceId(s.id); setNewService(null); },
                      })}>Add</Button>
                    <Button size="sm" variant="ghost" onClick={() => setNewService(null)}>Back</Button>
                  </div>
                </div>
              ) : (
                <Button variant="ghost" size="sm" className="justify-start gap-1.5" onClick={() => setNewService({ name: '', kind: 'Equipment' })}><Plus className="h-4 w-4" /> Add a service</Button>
              )}
            </aside>

            {service && (
              <section className="flex flex-col gap-4 min-w-0">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center gap-3">
                  <ServiceBadge service={service.kind} />
                  <span className="text-lg font-bold text-slate-900 dark:text-slate-50">{service.name}</span>
                  <span className="text-xs text-slate-500">{KIND_HELP[service.kind]}</span>
                  <div className="ml-auto flex flex-wrap items-center gap-3 text-sm">
                    {(['own_allowed', 'partner_allowed'] as const).map((k) => (
                      <label key={k} className="inline-flex items-center gap-1.5">
                        <input type="checkbox" checked={service[k]} onChange={(e) => run.mutate({ do: () => api.updateService(service.id, { [k]: e.target.checked }), msg: 'Saved.' })} />
                        {k === 'own_allowed' ? (service.kind === 'Transport' ? 'Own fleet' : 'Our own') : 'Partner'}
                      </label>
                    ))}
                    <label className="inline-flex items-center gap-1.5">
                      <input type="checkbox" checked={service.is_active} onChange={(e) => run.mutate({ do: () => api.updateService(service.id, { is_active: e.target.checked }), msg: e.target.checked ? 'Switched on.' : 'Switched off: no longer offered on new orders.' })} />
                      Offered
                    </label>
                    {service.types.every((t) => t.used_on === 0) && (
                      <Button variant="ghost" size="sm" className="text-rose-600 gap-1" onClick={() => run.mutate({ do: () => api.deleteService(service.id), msg: `${service.name} deleted.`, after: () => setServiceId(null) })}>
                        <Trash2 className="h-4 w-4" /> Delete
                      </Button>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                        <th className="px-3 py-2.5 font-bold">Type</th>
                        <th className="px-3 py-2.5 font-bold">Priced per</th>
                        <th className="px-3 py-2.5 font-bold text-right">Price</th>
                        <th className="px-3 py-2.5 font-bold text-right">Cost</th>
                        <th className="px-3 py-2.5 font-bold">Asks</th>
                        <th className="px-3 py-2.5 font-bold">Used</th>
                        <th className="px-3 py-2.5" />
                      </tr>
                    </thead>
                    <tbody>
                      {service.types.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">No types yet. Add the first one below.</td></tr>}
                      {service.types.map((t) => (
                        <tr key={t.id} className={cn('border-b border-slate-100 dark:border-slate-800', !t.is_active && 'opacity-50')}>
                          <td className="px-3 py-2.5 font-semibold">{t.name}{!t.is_active && <span className="ml-1 text-xs font-normal text-slate-500">(off)</span>}</td>
                          <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">{service.kind === 'Transport' ? 'trip' : t.rate_unit ? `${t.rate_unit.toLowerCase()}${t.planned_units ? ` · ${t.planned_units} booked` : ''}` : '—'}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{t.unit_price != null ? sar(t.unit_price) : '—'}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{t.unit_cost != null ? sar(t.unit_cost) : '—'}</td>
                          <td className="px-3 py-2.5 text-xs text-slate-600 dark:text-slate-300">{t.fields.length ? t.fields.map((f) => `${f.label}${f.required ? '*' : ''}`).join(', ') : '—'}</td>
                          <td className="px-3 py-2.5 text-xs tabular-nums text-slate-500">{t.used_on ? `${t.used_on} line${t.used_on === 1 ? '' : 's'}` : '—'}</td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <Button size="sm" variant="ghost" onClick={() => setTypeDraft(toDraft(t))}>Edit</Button>
                            {t.used_on === 0 && <Button size="sm" variant="ghost" className="text-rose-600" aria-label={`Delete ${t.name}`} onClick={() => run.mutate({ do: () => api.deleteType(t.id), msg: `${t.name} deleted.` })}><Trash2 className="h-4 w-4" /></Button>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!typeDraft && <div className="p-2"><Button size="sm" variant="ghost" className="gap-1.5" onClick={() => setTypeDraft(toDraft())}><Plus className="h-4 w-4" /> Add a type</Button></div>}
                </div>

                {typeDraft && (
                  <div className="rounded-xl border border-brand/40 bg-white dark:bg-slate-900 p-4 flex flex-col gap-4">
                    <h2 className="text-sm font-bold">{typeDraft.id ? `Edit ${typeDraft.name}` : `New ${service.name} type`}</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <label className="flex flex-col gap-1 lg:col-span-2"><span className={labelCls}>Name *</span>
                        <Input id="type-name" value={typeDraft.name} onChange={(e) => setTypeDraft({ ...typeDraft, name: e.target.value })} placeholder={service.kind === 'Equipment' ? 'e.g. Crane 50 TON' : service.kind === 'Manpower' ? 'e.g. Wooden crating' : 'e.g. Frozen / reefer'} /></label>
                      <label className="flex flex-col gap-1 lg:col-span-2"><span className={labelCls}>Description</span>
                        <Input id="type-desc" value={typeDraft.description} onChange={(e) => setTypeDraft({ ...typeDraft, description: e.target.value })} /></label>
                      {service.kind !== 'Transport' && (
                        <>
                          <label className="flex flex-col gap-1"><span className={labelCls}>Priced per</span>
                            <select id="type-unit" className={cn(selectCls, 'h-10')} value={typeDraft.rate_unit} onChange={(e) => setTypeDraft({ ...typeDraft, rate_unit: e.target.value as TypeDraft['rate_unit'] })}>
                              <option value="">Choose on the order</option><option value="Hour">Hour</option><option value="Day">Day</option><option value="Job">Whole job</option>
                            </select></label>
                          {typeDraft.rate_unit && typeDraft.rate_unit !== 'Job' && (
                            <label className="flex flex-col gap-1"><span className={labelCls}>Usual {typeDraft.rate_unit === 'Hour' ? 'hours' : 'days'}</span>
                              <Input id="type-units" type="number" min={0} value={typeDraft.planned_units} onChange={(e) => setTypeDraft({ ...typeDraft, planned_units: e.target.value })} /></label>
                          )}
                        </>
                      )}
                      <label className="flex flex-col gap-1"><span className={labelCls}>Price per {service.kind === 'Transport' ? 'trip' : typeDraft.rate_unit ? typeDraft.rate_unit.toLowerCase() : 'unit'} (SAR)</span>
                        <Input id="type-price" type="number" min={0} step="0.01" value={typeDraft.unit_price} onChange={(e) => setTypeDraft({ ...typeDraft, unit_price: e.target.value })} placeholder={service.kind === 'Transport' ? 'Quotation wins' : ''} /></label>
                      <label className="flex flex-col gap-1"><span className={labelCls}>{service.kind === 'Transport' ? 'Partner cost' : 'Cost'} per {service.kind === 'Transport' ? 'trip' : 'unit'} (SAR)</span>
                        <Input id="type-cost" type="number" min={0} step="0.01" value={typeDraft.unit_cost} onChange={(e) => setTypeDraft({ ...typeDraft, unit_cost: e.target.value })} /></label>
                      <label className="inline-flex items-center gap-2 text-sm self-end pb-2"><input type="checkbox" checked={typeDraft.is_active} onChange={(e) => setTypeDraft({ ...typeDraft, is_active: e.target.checked })} /> Offered on new orders</label>
                    </div>

                    <div className="flex flex-col gap-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-sm font-bold">Questions on the order</h3>
                        <span className="text-xs text-slate-500">Orders keep the answers as asked, even if you change these later.</span>
                      </div>
                      {typeDraft.fields.length === 0 && <p className="text-xs text-slate-500">No questions: the order just records the type.</p>}
                      {typeDraft.fields.map((f, i) => (
                        <div key={i} className="grid grid-cols-1 md:grid-cols-[minmax(0,1.2fr)_140px_minmax(0,1.4fr)_auto_auto] gap-2 items-center rounded-lg border border-slate-200 dark:border-slate-700 p-2">
                          <Input id={`f-label-${i}`} aria-label="Question" value={f.label} onChange={(e) => setField(i, { label: e.target.value })} placeholder="e.g. Weight" />
                          <select id={`f-type-${i}`} aria-label="Answer type" className={selectCls} value={f.type} onChange={(e) => setField(i, { type: e.target.value as FieldType })}>
                            {(Object.keys(FIELD_TYPE_LABEL) as FieldType[]).map((t) => <option key={t} value={t}>{FIELD_TYPE_LABEL[t]}</option>)}
                          </select>
                          {f.type === 'select'
                            ? <Input id={`f-opts-${i}`} aria-label="Choices" value={f.options} onChange={(e) => setField(i, { options: e.target.value })} placeholder="Choices, separated by commas" />
                            : f.type === 'number'
                              ? <Input id={`f-unit-${i}`} aria-label="Unit" value={f.unit} onChange={(e) => setField(i, { unit: e.target.value })} placeholder="Unit (kg, pallets…) optional" />
                              : <span className="text-xs text-slate-400">{f.type === 'yesno' ? 'Answered with a tick' : f.type === 'date' ? 'A day' : 'Free text'}</span>}
                          <label className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap"><input type="checkbox" checked={f.required} onChange={(e) => setField(i, { required: e.target.checked })} /> Required</label>
                          <span className="inline-flex">
                            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Move up" disabled={i === 0} onClick={() => moveField(i, -1)}><ArrowUp className="h-4 w-4" /></Button>
                            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Move down" disabled={i === typeDraft.fields.length - 1} onClick={() => moveField(i, 1)}><ArrowDown className="h-4 w-4" /></Button>
                            <Button size="icon" variant="ghost" className="h-8 w-8 text-rose-600" aria-label="Remove question" onClick={() => setTypeDraft({ ...typeDraft, fields: typeDraft.fields.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button>
                          </span>
                        </div>
                      ))}
                      <Button size="sm" variant="outline" className="self-start gap-1.5 border-dashed" onClick={() => setTypeDraft({ ...typeDraft, fields: [...typeDraft.fields, { label: '', type: 'text', options: '', unit: '', required: false }] })}>
                        <Plus className="h-4 w-4" /> Add a question
                      </Button>
                    </div>

                    <div className="flex gap-2">
                      <Button disabled={!typeDraft.name.trim() || run.isPending} onClick={saveType}>{run.isPending ? 'Saving…' : 'Save type'}</Button>
                      <Button variant="ghost" onClick={() => setTypeDraft(null)}>Back</Button>
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
