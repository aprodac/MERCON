import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowRight, Boxes, History, Lock, Search, Smartphone, Truck, X, Monitor, Sparkles, Check } from 'lucide-react';

import { SettingsPage, SettingsRow, SettingsSection } from '@/components/settings/SettingsKit';
import Btn from '@/components/ui/Btn';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { authStore } from '@/store/authStore';
import { settingsService } from '@/services/settingsService';
import {
  BUSINESS_PACKS, MODULES, MODULE_GROUPS, checkModules, dependentsOf, moduleDef, packSelection, requirementsOf,
  type BusinessPack, type FeatureKey, type ModuleApp, type ModuleDef, type ModuleKey,
} from '@mercon/shared-types';
import { cn } from '@/lib/utils';

/**
 * Settings → Modules (superadmin): what this company has switched on, from the shared module registry
 * (packages/shared-types/src/modules.ts). Requirements are kept consistent while editing: switching a
 * module on also switches on what it needs; switching one off takes the modules that need it along.
 */

type ModuleState = 'active' | 'coming_soon' | 'hidden';
type Filter = 'all' | 'on' | 'off' | 'add-on';

const STATES: { value: ModuleState; label: string }[] = [
  { value: 'active', label: 'On' },
  { value: 'coming_soon', label: 'Coming soon' },
  { value: 'hidden', label: 'Hidden' },
];
const STATE_TEXT: Record<ModuleState, string> = { active: 'on', coming_soon: 'coming soon', hidden: 'hidden' };

const APP_META: Record<ModuleApp, { label: string; Icon: typeof Monitor }> = {
  web: { label: 'Web', Icon: Monitor },
  operator: { label: 'Operator app', Icon: Smartphone },
  driver: { label: 'Driver app', Icon: Truck },
};

const SELECTABLE = MODULES.filter((m) => !m.internal);

interface Draft { enabled: ModuleKey[]; hidden: ModuleKey[]; featuresOff: FeatureKey[]; landing: string }

const stateOf = (d: Pick<Draft, 'enabled' | 'hidden'>, key: ModuleKey): ModuleState =>
  d.enabled.includes(key) ? 'active' : d.hidden.includes(key) ? 'hidden' : 'coming_soon';

/** Sets one module's state and keeps requirements consistent; returns the other modules it moved. */
function applyState(d: Draft, key: ModuleKey, state: ModuleState): { next: Draft; alsoOn: ModuleKey[]; alsoOff: ModuleKey[] } {
  let enabled = d.enabled.filter((k) => k !== key);
  let hidden = d.hidden.filter((k) => k !== key);
  const alsoOn: ModuleKey[] = [];
  const alsoOff: ModuleKey[] = [];
  if (state === 'active') {
    enabled = [...enabled, key];
    for (const r of requirementsOf(key)) if (!enabled.includes(r)) { enabled.push(r); hidden = hidden.filter((k) => k !== r); alsoOn.push(r); }
  } else {
    if (state === 'hidden') hidden = [...hidden, key];
    for (const dep of dependentsOf(key, d.enabled)) {
      enabled = enabled.filter((k) => k !== dep);
      if (state === 'hidden' && !hidden.includes(dep)) hidden.push(dep);
      alsoOff.push(dep);
    }
  }
  return { next: { ...d, enabled, hidden }, alsoOn, alsoOff };
}

const labelOf = (k: string) => moduleDef(k)?.label ?? k;

export default function ModuleGovernancePage() {
  const queryClient = useQueryClient();
  const user = authStore.getUser();
  const isSuperAdmin = (user as any)?.isSuperAdmin === true;

  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: settingsService.get });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pack, setPack] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [packsOpen, setPacksOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const saved: Draft | null = useMemo(() => settings ? {
    enabled: (settings.enabledModules ?? []) as ModuleKey[],
    hidden: (settings.hiddenModules ?? []) as ModuleKey[],
    featuresOff: (settings.disabledFeatures ?? []) as FeatureKey[],
    landing: (settings as any).defaultRedirectModule || 'quotations',
  } : null, [settings]);
  useEffect(() => { if (saved) { setDraft(saved); setPack(null); } }, [saved]);

  const changes = useMemo(() => {
    if (!draft || !saved) return [] as { key: string; label: string; from: string; to: string }[];
    const out: { key: string; label: string; from: string; to: string }[] = [];
    for (const m of SELECTABLE) {
      const a = stateOf(saved, m.key), b = stateOf(draft, m.key);
      if (a !== b) out.push({ key: m.key, label: m.label, from: STATE_TEXT[a], to: STATE_TEXT[b] });
      for (const f of m.features ?? []) {
        const fa = saved.featuresOff.includes(f.key) ? 'off' : 'on', fb = draft.featuresOff.includes(f.key) ? 'off' : 'on';
        if (fa !== fb) out.push({ key: f.key, label: f.label, from: fa, to: fb });
      }
    }
    if (saved.landing !== draft.landing) out.push({ key: 'landing', label: 'Landing page', from: labelOf(saved.landing), to: labelOf(draft.landing) });
    return out;
  }, [draft, saved]);
  const problems = draft ? checkModules(draft.enabled) : [];

  const save = useMutation({
    mutationFn: () => settingsService.update({
      enabledModules: draft!.enabled,
      hiddenModules: draft!.hidden,
      disabledFeatures: draft!.featuresOff,
      defaultRedirectModule: draft!.landing,
      ...(pack ? { pack } : {}),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      queryClient.invalidateQueries({ queryKey: ['settings', 'public'] });
      queryClient.invalidateQueries({ queryKey: ['module-history'] });
      toast.success('Modules saved. Menus update for everyone on their next page load; the phone apps on their next start.');
    },
    onError: (err: any) => toast.error(err.response?.data?.error?.message || 'Could not save the modules.'),
  });

  if (!draft || !saved) {
    return <SettingsPage title="Modules"><div className="h-64 rounded-xl bg-muted animate-pulse" /></SettingsPage>;
  }

  const setModule = (key: ModuleKey, state: ModuleState) => {
    const { next, alsoOn, alsoOff } = applyState(draft, key, state);
    setDraft(next);
    if (alsoOn.length) toast.message(`Also switched on: ${alsoOn.map(labelOf).join(', ')}`, { description: `${labelOf(key)} needs ${alsoOn.length === 1 ? 'it' : 'them'}.` });
    if (alsoOff.length) toast.message(`Also switched off: ${alsoOff.map(labelOf).join(', ')}`, { description: `${alsoOff.length === 1 ? 'It needs' : 'They need'} ${labelOf(key)}.` });
  };
  const setFeature = (key: FeatureKey, on: boolean) =>
    setDraft({ ...draft, featuresOff: on ? draft.featuresOff.filter((f) => f !== key) : [...new Set([...draft.featuresOff, key])] });

  const q = search.trim().toLowerCase();
  const visible = (m: ModuleDef) => {
    const st = stateOf(draft, m.key);
    if (filter === 'on' && st !== 'active') return false;
    if (filter === 'off' && st === 'active') return false;
    if (filter === 'add-on' && m.tier !== 'add-on') return false;
    if (!q) return true;
    return `${m.label} ${m.description} ${(m.features ?? []).map((f) => `${f.label} ${f.description}`).join(' ')}`.toLowerCase().includes(q);
  };

  const onCount = SELECTABLE.filter((m) => draft.enabled.includes(m.key)).length;
  const hiddenCount = SELECTABLE.filter((m) => draft.hidden.includes(m.key)).length;
  const soonCount = SELECTABLE.length - onCount - hiddenCount;
  const featuresOff = draft.featuresOff.length;
  const landingOptions = SELECTABLE.filter((m) => draft.enabled.includes(m.key) || m.key === draft.landing);
  const readOnly = !isSuperAdmin;

  return (
    <SettingsPage
      title="Modules"
      wide
      description={<>What this company uses. <strong className="font-semibold text-foreground">Coming soon</strong> shows a page locked in the menu; <strong className="font-semibold text-foreground">Hidden</strong> removes it. Switching off never deletes data.</>}
      actions={
        <>
          <Btn label="Change history" variant="outline" size="sm" icon={<History className="h-4 w-4" />} onClick={() => setHistoryOpen(true)} />
          {!readOnly && <Btn label="Apply a business pack" size="sm" icon={<Sparkles className="h-4 w-4" />} onClick={() => setPacksOpen(true)} />}
        </>
      }
    >
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Count label="On" value={onCount} tone="text-[#16A34A]" />
        <Count label="Coming soon" value={soonCount} />
        <Count label="Hidden" value={hiddenCount} />
        <Count label="Features off" value={featuresOff} tone={featuresOff ? 'text-amber-600' : undefined} />
      </div>

      <SettingsSection>
        <SettingsRow label="Landing page" description="Where people go when they open a page that is switched off." htmlFor="landing-page">
          <Select value={draft.landing} onValueChange={(v) => setDraft({ ...draft, landing: v })} disabled={readOnly}>
            <SelectTrigger id="landing-page" className="h-9 w-full sm:w-[240px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {landingOptions.map((m) => <SelectItem key={m.key} value={m.key}>{m.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsSection>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input id="module-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search modules and features" className="h-9 pl-8" />
        </div>
        <div role="radiogroup" aria-label="Show" className="inline-flex rounded-lg bg-muted p-0.5">
          {([['all', 'All'], ['on', 'On'], ['off', 'Not on'], ['add-on', 'Add-ons']] as const).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={filter === v} onClick={() => setFilter(v)}
              className={cn('h-8 px-3 rounded-md text-xs font-bold', filter === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{l}</button>
          ))}
        </div>
      </div>

      {MODULE_GROUPS.map((group) => {
        const list = SELECTABLE.filter((m) => m.group === group && visible(m));
        if (!list.length) return null;
        return (
          <SettingsSection key={group} title={group} flush>
            <ul className="divide-y divide-black/[0.05] dark:divide-white/10 border-t border-black/[0.05] dark:border-white/10">
              {list.map((m) => (
                <ModuleRow key={m.key} m={m} draft={draft} readOnly={readOnly}
                  onState={(st) => setModule(m.key, st)} onFeature={setFeature} />
              ))}
            </ul>
          </SettingsSection>
        );
      })}
      {MODULE_GROUPS.every((g) => !SELECTABLE.some((m) => m.group === g && visible(m))) && (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Nothing matches.</p>
      )}

      {changes.length > 0 && (
        <div className="sticky bottom-4 z-10 flex flex-col gap-3 rounded-2xl border border-black/[0.08] dark:border-white/10 bg-card px-5 py-3 shadow-lg animate-fade-in sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">
              {changes.length} change{changes.length === 1 ? '' : 's'} not saved{pack ? ` · from the ${BUSINESS_PACKS.find((p) => p.key === pack)?.label ?? pack} pack` : ''}
            </p>
            <p className="text-xs text-muted-foreground truncate">{changes.slice(0, 6).map((c) => `${c.label} → ${c.to}`).join(' · ')}{changes.length > 6 ? ` · +${changes.length - 6} more` : ''}</p>
            {problems.length > 0 && <p className="text-xs font-semibold text-rose-600">{problems.map((p) => p.message).join(' ')}</p>}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Btn label="Discard" variant="ghost" size="sm" onClick={() => { setDraft(saved); setPack(null); }} />
            <Btn label="Save changes" size="sm" isLoading={save.isPending} disabled={problems.length > 0 || readOnly} onClick={() => save.mutate()} />
          </div>
        </div>
      )}

      <PacksDialog open={packsOpen} current={draft} onClose={() => setPacksOpen(false)}
        onUse={(p) => {
          const sel = packSelection(p);
          setDraft({ ...draft, enabled: sel.enabledModules, hidden: draft.hidden.filter((k) => !sel.enabledModules.includes(k)), featuresOff: sel.disabledFeatures });
          setPack(p.key);
          setPacksOpen(false);
          toast.success(`${p.label} pack applied below. Check the changes, then save.`);
        }} />
      <HistorySheet open={historyOpen} onClose={() => setHistoryOpen(false)} />
    </SettingsPage>
  );
}

function Count({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-xl border border-black/[0.06] dark:border-white/10 bg-card px-4 py-3">
      <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('text-2xl font-extrabold tabular-nums text-foreground', tone)}>{value}</p>
    </div>
  );
}

function ModuleRow({ m, draft, readOnly, onState, onFeature }: {
  m: ModuleDef; draft: Draft; readOnly: boolean; onState: (s: ModuleState) => void; onFeature: (k: FeatureKey, on: boolean) => void;
}) {
  const state = stateOf(draft, m.key);
  const core = m.tier === 'core';
  const missing = (m.requires ?? []).filter((r) => !draft.enabled.includes(r));
  const neededBy = state === 'active' ? dependentsOf(m.key, draft.enabled) : [];
  return (
    <li className="px-5 py-3.5 flex flex-col gap-2.5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className={cn('min-w-0 flex flex-col gap-1', state === 'hidden' && 'opacity-60')}>
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-sm font-semibold text-foreground">{m.label}</p>
            {core && <span className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-muted-foreground"><Lock className="h-2.5 w-2.5" /> Core</span>}
            {m.tier === 'add-on' && <span className="rounded-full bg-sky-50 dark:bg-sky-950/40 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-sky-700 dark:text-sky-300">Add-on</span>}
          </div>
          <p className="text-xs text-muted-foreground">{m.description}</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              {m.apps.map((a) => { const A = APP_META[a]; return <span key={a} className="inline-flex items-center gap-1"><A.Icon className="h-3 w-3" />{A.label}</span>; })}
            </span>
            {m.requires?.length ? (
              <span className={cn(missing.length && state !== 'active' ? 'text-amber-700 dark:text-amber-400' : '')}>Needs {m.requires.map(labelOf).join(', ')}</span>
            ) : null}
            {neededBy.length > 0 && <span>Needed by {neededBy.map(labelOf).join(', ')}</span>}
          </div>
        </div>
        {core ? (
          <span className="shrink-0 self-start inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-muted text-xs font-bold text-[#16A34A]"><Check className="h-3.5 w-3.5" /> Always on</span>
        ) : (
          <div role="radiogroup" aria-label={`${m.label} availability`} className="inline-flex shrink-0 self-start rounded-lg bg-muted p-0.5">
            {STATES.map((option) => {
              const selected = state === option.value;
              return (
                <button key={option.value} type="button" role="radio" aria-checked={selected} disabled={readOnly} onClick={() => onState(option.value)}
                  className={cn('h-7 px-3 rounded-md text-xs font-bold transition-colors disabled:cursor-not-allowed',
                    selected ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                    selected && option.value === 'active' && 'text-[#16A34A]')}>
                  {option.label}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {(m.features ?? []).length > 0 && (
        <ul className="ml-0 sm:ml-4 flex flex-col gap-1.5 border-l-2 border-black/[0.06] dark:border-white/10 pl-3">
          {m.features!.map((f) => {
            const on = state === 'active' && !draft.featuresOff.includes(f.key);
            const id = `feature-${f.key.replace(':', '-')}`;
            return (
              <li key={f.key} className={cn('flex items-start justify-between gap-3', state !== 'active' && 'opacity-50')}>
                <label htmlFor={id} className="min-w-0 cursor-pointer">
                  <span className="block text-[13px] font-semibold text-foreground">{f.label}</span>
                  <span className="block text-[11.5px] text-muted-foreground">{f.description}</span>
                </label>
                <Switch id={id} checked={on} disabled={readOnly || state !== 'active'} onCheckedChange={(v) => onFeature(f.key, v)} />
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

function PacksDialog({ open, current, onClose, onUse }: { open: boolean; current: Draft; onClose: () => void; onUse: (p: BusinessPack) => void }) {
  const [pick, setPick] = useState<string>(BUSINESS_PACKS[0].key);
  const p = BUSINESS_PACKS.find((x) => x.key === pick)!;
  const sel = packSelection(p);
  const turnOn = SELECTABLE.filter((m) => sel.enabledModules.includes(m.key) && !current.enabled.includes(m.key));
  const turnOff = SELECTABLE.filter((m) => !sel.enabledModules.includes(m.key) && current.enabled.includes(m.key));
  const featOff = sel.disabledFeatures.filter((f) => !current.featuresOff.includes(f));
  const featOn = current.featuresOff.filter((f) => !sel.disabledFeatures.includes(f));
  const nothing = !turnOn.length && !turnOff.length && !featOff.length && !featOn.length;
  const fLabel = (k: string) => MODULES.flatMap((m) => m.features ?? []).find((f) => f.key === k)?.label ?? k;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Apply a business pack</DialogTitle>
          <DialogDescription>A starting set of modules for a kind of transport company. You can change anything afterwards; nothing is saved until you press Save.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4">
          <div role="radiogroup" aria-label="Business pack" className="flex flex-col gap-2">
            {BUSINESS_PACKS.map((x) => (
              <button key={x.key} type="button" role="radio" aria-checked={pick === x.key} onClick={() => setPick(x.key)}
                className={cn('flex items-start gap-3 rounded-xl border p-3 text-left transition-colors', pick === x.key ? 'border-brand ring-2 ring-brand/20 bg-brand/5' : 'border-border hover:border-foreground/20')}>
                <Boxes className={cn('h-5 w-5 mt-0.5 shrink-0', pick === x.key ? 'text-brand' : 'text-muted-foreground')} />
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-foreground">{x.label}</span>
                  <span className="block text-xs text-muted-foreground">{x.example}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="rounded-xl bg-muted/60 p-4 flex flex-col gap-3 min-w-0">
            <p className="text-sm text-foreground">{p.description}</p>
            {nothing ? (
              <p className="text-sm font-semibold text-[#16A34A] flex items-center gap-1.5"><Check className="h-4 w-4" /> Matches what you have now.</p>
            ) : (
              <div className="flex flex-col gap-2.5 text-xs">
                {turnOn.length > 0 && <Diff title="Switched on" tone="text-[#16A34A]" items={turnOn.map((m) => m.label)} />}
                {turnOff.length > 0 && <Diff title="Switched off (shows as coming soon)" tone="text-rose-600" items={turnOff.map((m) => m.label)} />}
                {featOn.length > 0 && <Diff title="Features on" tone="text-[#16A34A]" items={featOn.map(fLabel)} />}
                {featOff.length > 0 && <Diff title="Features off" tone="text-rose-600" items={featOff.map(fLabel)} />}
              </div>
            )}
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Btn label="Cancel" variant="ghost" size="sm" onClick={onClose} />
          <Btn label={`Use ${p.label}`} size="sm" icon={<ArrowRight className="h-4 w-4" />} disabled={nothing} onClick={() => onUse(p)} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Diff({ title, tone, items }: { title: string; tone: string; items: string[] }) {
  return (
    <div>
      <p className={cn('font-bold', tone)}>{title} · {items.length}</p>
      <p className="text-muted-foreground">{items.join(', ')}</p>
    </div>
  );
}

function HistorySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const q = useQuery({ queryKey: ['module-history'], queryFn: settingsService.getModuleHistory, enabled: open });
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-md p-0 flex flex-col">
        <div className="px-5 pt-5 pb-4 border-b border-border pr-14">
          <SheetTitle>Change history</SheetTitle>
          <SheetDescription>Who switched which module or feature, newest first.</SheetDescription>
        </div>
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4">
          {q.isLoading && <div className="h-24 rounded-xl bg-muted animate-pulse" />}
          {q.data && q.data.length === 0 && <p className="text-sm text-muted-foreground">No changes recorded yet. Changes are recorded from now on.</p>}
          {q.data?.map((h) => (
            <div key={h.id} className="flex flex-col gap-1.5">
              <p className="text-xs text-muted-foreground"><span className="font-semibold text-foreground">{h.by}</span> · {new Date(h.at).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}{h.pack ? ` · ${BUSINESS_PACKS.find((p) => p.key === h.pack)?.label ?? h.pack} pack` : ''}</p>
              <ul className="flex flex-col gap-1">
                {h.changes.map((c) => (
                  <li key={c.key} className="flex items-center gap-2 text-[13px]">
                    <span className="font-semibold text-foreground">{c.label}</span>
                    <span className="text-muted-foreground">{c.from}</span>
                    <ArrowRight className="h-3 w-3 text-muted-foreground" />
                    <span className={cn('font-semibold', c.to === 'on' ? 'text-[#16A34A]' : c.to === 'off' || c.to === 'hidden' ? 'text-rose-600' : 'text-foreground')}>{c.to}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="border-t border-border px-5 py-3"><Btn label="Close" variant="ghost" size="sm" icon={<X className="h-4 w-4" />} onClick={onClose} /></div>
      </SheetContent>
    </Sheet>
  );
}
