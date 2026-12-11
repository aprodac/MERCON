/**
 * Demo data tab (companies marked Demo): load a demo pack, reset to it, or clear the company's
 * business data, from the company's own system (POST /platform/demo-data). That system refuses
 * unless it runs with DEMO_DATA=on, so this can't touch a live company. Office accounts,
 * settings and the plan stay on reset and clear.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Database, Eraser, PackagePlus, RotateCcw } from 'lucide-react';
import { api, type Company } from '../api';
import { Button, Card, Dialog, Field, Pill, cn, inputCls, useToast, when } from '../ui';

interface DemoStatus {
  enabled: boolean;
  packs: { key: string; label: string; description: string }[];
  counts: { trips: number; demo_trips: number; customers: number; drivers: number; trucks: number };
  last: { action: string; at: string; pack: string | null; by: string | null } | null;
}
type Action = 'load' | 'reset' | 'clear';

const ACTION: Record<Action, { title: string; button: string; warn: string | null }> = {
  load: { title: 'Load demo data', button: 'Load', warn: null },
  reset: { title: 'Reset demo data', button: 'Reset', warn: 'Removes every trip, customer, driver, truck, quotation and finance record in this company, then loads the pack fresh. Office accounts and settings stay.' },
  clear: { title: 'Clear the company', button: 'Clear', warn: 'Removes every trip, customer, driver, truck, quotation and finance record in this company. Office accounts and settings stay.' },
};

export function DemoTab({ c, canRun }: { c: Company; canRun: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['demo-data', c.id], queryFn: () => api<DemoStatus>(`/clients/${c.id}/demo-data`), enabled: !!c.last_check?.ok });
  const [pack, setPack] = useState<string | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (c.status !== 'Demo') return <Card className="p-6 text-sm text-muted">Demo data is only for companies marked <b>Demo</b>. Change the status under Settings if this is a demo company.</Card>;
  if (!c.last_check?.ok) return <Card className="p-6 text-sm text-muted">Shows once this company’s system answers.</Card>;
  if (q.isLoading) return <div className="h-48 animate-pulse rounded-xl bg-sunk" />;
  if (q.isError) return <Card className="p-6 text-sm text-bad">{(q.error as Error).message}</Card>;
  const s = q.data!;
  const chosen = pack ?? s.packs[0]?.key ?? null;
  const hasData = s.counts.trips > 0;

  const open = (a: Action) => { setAction(a); setConfirm(''); setError(null); };
  const run = async () => {
    if (!action) return;
    setBusy(true); setError(null);
    try {
      await api(`/clients/${c.id}/demo-data`, { body: { action, pack: action === 'clear' ? null : chosen, confirm } });
      qc.invalidateQueries({ queryKey: ['demo-data', c.id] });
      qc.invalidateQueries({ queryKey: ['company', c.id] });
      qc.invalidateQueries({ queryKey: ['activity', c.id] });
      toast(action === 'clear' ? 'Company cleared' : action === 'reset' ? 'Demo data reset' : 'Demo data loaded', 'ok');
      setAction(null);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="flex flex-col gap-4">
      {!s.enabled && (
        <Card className="border-warn-soft bg-warn-soft/50 p-4 text-sm">
          <b>Demo data is switched off on this company’s server.</b> It works only on a server started with <code className="font-mono">DEMO_DATA=on</code> (the Linaul demo stack has it), so a live company can never be wiped from here.
        </Card>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {([['Trips', s.counts.trips], ['Customers', s.counts.customers], ['Drivers', s.counts.drivers], ['Trucks', s.counts.trucks]] as const).map(([l, v]) => (
          <Card key={l} className="px-4 py-3"><p className="text-[11px] font-bold uppercase tracking-wider text-muted">{l}</p><p className="text-2xl font-extrabold tabular">{v}</p></Card>
        ))}
      </div>
      <Card className="p-4">
        <p className="text-sm font-bold">Demo pack</p>
        <div role="radiogroup" className="mt-3 grid gap-2 sm:grid-cols-2">
          {s.packs.map((p) => (
            <button key={p.key} type="button" role="radio" aria-checked={chosen === p.key} onClick={() => setPack(p.key)}
              className={cn('rounded-xl border p-3 text-left transition', chosen === p.key ? 'border-accent bg-accent-soft' : 'border-line hover:bg-sunk/60')}>
              <span className="flex items-center gap-1.5 text-sm font-bold"><Database className="h-4 w-4" />{p.label}</span>
              <span className="mt-1 block text-[12px] leading-snug text-muted">{p.description}</span>
            </button>
          ))}
        </div>
        <p className="mt-3 text-[12.5px] text-muted">
          {s.last ? <>Last: {s.last.action === 'DEMO_DATA_LOADED' ? 'loaded' : s.last.action === 'DEMO_DATA_RESET' ? 'reset' : 'cleared'}{s.last.pack ? <> <Pill tone="accent" dot={false}>{s.packs.find((p) => p.key === s.last!.pack)?.label ?? s.last.pack}</Pill></> : null} {when(s.last.at)}{s.last.by ? ` by ${s.last.by.replace(/^Linaul Control Center \((.*)\)$/, '$1')}` : ''}.</> : 'No demo data loaded from the Control Center yet.'}
          {s.counts.demo_trips > 0 && ` ${s.counts.demo_trips} of the trips are demo data.`}
        </p>
        {canRun && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => open('load')} disabled={!s.enabled || !chosen || hasData} title={hasData ? 'The company already has trips: use Reset' : undefined}><PackagePlus className="h-4 w-4" /> Load</Button>
            <Button kind="outline" onClick={() => open('reset')} disabled={!s.enabled || !chosen}><RotateCcw className="h-4 w-4" /> Reset to the pack</Button>
            <Button kind="danger" onClick={() => open('clear')} disabled={!s.enabled || !hasData}><Eraser className="h-4 w-4" /> Clear</Button>
          </div>
        )}
      </Card>

      <Dialog open={!!action} onClose={() => setAction(null)} title={action ? ACTION[action].title : ''}
        description={action && action !== 'clear' ? s.packs.find((p) => p.key === chosen)?.label : undefined}
        footer={<><Button kind="ghost" onClick={() => setAction(null)}>Cancel</Button>
          <Button kind={action === 'load' ? 'primary' : 'danger'} onClick={run} busy={busy} disabled={confirm.trim().toLowerCase() !== c.key}>{action ? ACTION[action].button : ''}</Button></>}>
        <div className="flex flex-col gap-3">
          {action && ACTION[action].warn && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{ACTION[action].warn}</p>}
          <Field label={`Type ${c.key} to confirm`}><input id="demo-confirm" className={cn(inputCls, 'font-mono')} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoFocus /></Field>
          {busy && <p className="text-[12.5px] text-muted">This can take up to a minute.</p>}
          {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm font-semibold text-bad">{error}</p>}
        </div>
      </Dialog>
    </div>
  );
}
