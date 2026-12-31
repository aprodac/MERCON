import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, History, Loader2, Save, Undo2 } from 'lucide-react';

import { SettingsPage, SettingsRow, SettingsSection, StatusDot } from '@/components/settings/SettingsKit';
import Btn from '@/components/ui/Btn';
import ConfirmModal from '@/components/ui/ConfirmModal';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { formatBytes } from '@/lib/fileDrop';
import { backupService, type Backup, type BackupJob, type BackupPhase, type BackupStatus } from '@/services/backupService';

const CONFIRM_WORDS = 'GO BACK';

const KIND_LABEL: Record<Backup['kind'], string> = {
  auto: 'Automatic',
  manual: 'Made by hand',
  safety: 'Before going back',
  release: 'Before an update',
  nightly: 'Nightly check',
};

const STEPS: { phase: BackupPhase; label: string }[] = [
  { phase: 'saving', label: 'Save today’s data first' },
  { phase: 'loading', label: 'Load the backup beside the live data' },
  { phase: 'migrating', label: 'Bring it up to the current version' },
  { phase: 'switching', label: 'Switch over' },
  { phase: 'restarting', label: 'Restart' },
];

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const dayAndTime = (iso: string) => `${new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}, ${time(iso)}`;
const errorText = (err: any, fallback: string) => err?.response?.data?.error?.message || fallback;

function ago(iso: string) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`;
  return `${Math.round(min / 1440)} days ago`;
}

export default function BackupsPage() {
  const queryClient = useQueryClient();
  const [naming, setNaming] = useState(false);
  const [note, setNote] = useState('');
  const [target, setTarget] = useState<{ file: string; at: string } | null>(null);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['backups'],
    queryFn: backupService.get,
    refetchInterval: (q) => {
      const d = q.state.data as BackupStatus | undefined;
      return d?.configured && (d.queued || d.job?.active) ? 2_000 : 20_000;
    },
  });
  const status = data?.configured ? data : null;
  const job = status?.job ?? null;
  const busy = Boolean(status?.queued || job?.active);
  const goingBack = Boolean(job && (job.type === 'restore' || job.type === 'undo'));

  // After going back, every other page's loaded data is from before: drop it.
  const wasGoingBack = useRef(false);
  useEffect(() => {
    if (job?.active && goingBack) wasGoingBack.current = true;
    else if (wasGoingBack.current && job && !job.active) {
      wasGoingBack.current = false;
      if (job.phase === 'done') queryClient.invalidateQueries();
    }
  }, [job, goingBack, queryClient]);

  const create = useMutation({
    mutationFn: () => backupService.create(note),
    onSuccess: () => {
      setNaming(false);
      setNote('');
      toast.success('Backup started');
      queryClient.invalidateQueries({ queryKey: ['backups'] });
    },
    onError: (err) => toast.error(errorText(err, 'Couldn’t start the backup')),
  });

  const days = useMemo(() => {
    const groups: { label: string; items: Backup[] }[] = [];
    for (const b of status?.backups ?? []) {
      const label = day(b.created_at);
      const last = groups[groups.length - 1];
      if (last?.label === label) last.items.push(b);
      else groups.push({ label, items: [b] });
    }
    return groups;
  }, [status?.backups]);

  const newest = status?.backups[0];
  const healthy = status?.online && !status.late;

  return (
    <SettingsPage
      title="Backups"
      description="Copies of the system’s data, made automatically. Pick a time to go back to if something goes badly wrong."
      actions={
        status && (
          <Btn label="Back up now" size="sm" icon={<Save size={13} />} disabled={busy || !status.online} onClick={() => setNaming(true)} />
        )
      }
    >
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : !data ? (
        <p className="text-sm text-red-600">{isError ? errorText(error, 'Couldn’t load the backups.') : ''}</p>
      ) : !status ? (
        <SettingsSection title="Not set up on this server">
          <p className="text-sm text-muted-foreground">The backup service starts with the next update of this server (docs/infra/BACKUP_RESTORE.md).</p>
        </SettingsSection>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
            <StatusDot tone={healthy ? 'green' : 'red'} />
            <span className="font-semibold text-foreground">
              {!status.online ? 'The backup service is not running' : status.late ? 'Automatic backups are late' : `Last backup ${newest ? ago(newest.created_at) : '—'}`}
            </span>
            <span className="text-muted-foreground">
              {healthy ? `· automatic every ${status.every_hours} hours` : 'Tell the Aprodac team. New work is not being backed up.'}
            </span>
          </div>

          {job && goingBack && (job.active || job.phase === 'failed') && <GoingBack job={job} />}
          {!goingBack && busy && (
            <p className="flex items-center gap-2 text-sm text-foreground"><Loader2 className="size-4 animate-spin text-muted-foreground" /> Saving a backup. You can keep working.</p>
          )}
          {job && !goingBack && job.phase === 'failed' && (
            <p className="flex items-center gap-2 text-sm text-red-600"><StatusDot tone="red" /> The last backup didn’t finish: {job.error}.</p>
          )}

          {status.undo && !busy && (
            <SettingsSection>
              <SettingsRow
                label={`The system’s data was switched on ${dayAndTime(status.undo.switched_at)}`}
                description={`The data it had before that is kept until ${dayAndTime(status.undo.until)}.`}
              >
                <Btn label="Undo" variant="outline" size="sm" icon={<Undo2 size={13} />} disabled={!status.online} onClick={() => setTarget({ file: 'undo', at: status.undo!.switched_at })} />
              </SettingsRow>
            </SettingsSection>
          )}

          <SettingsSection
            title="Go back to"
            description="All backups of the last 2 days, then one a day for 2 weeks, then one a week for 2 months. Ones made by hand stay 90 days."
            flush
          >
            {days.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-muted-foreground">No backups yet. The first one is made within a few minutes.</p>
            ) : (
              days.map((group) => (
                <div key={group.label}>
                  <h3 className="border-t border-black/[0.05] bg-black/[0.02] px-5 py-1.5 text-xs font-semibold text-muted-foreground dark:border-white/10 dark:bg-white/[0.03]">{group.label}</h3>
                  <ul className="divide-y divide-black/[0.05] dark:divide-white/10">
                    {group.items.map((b) => (
                      <li key={b.file} className="flex items-center gap-3 px-5 py-2.5 text-sm sm:gap-4">
                        <span className="w-[70px] shrink-0 font-semibold tabular-nums text-foreground">{time(b.created_at)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-foreground">{b.note || KIND_LABEL[b.kind]}</span>
                          <span className="block text-xs text-muted-foreground">
                            {[b.note ? KIND_LABEL[b.kind] : null, b.by, formatBytes(b.bytes), b.checked ? 'file checked' : null].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <Btn
                          label="Go back to this"
                          variant="outline"
                          size="sm"
                          icon={<History size={13} />}
                          disabled={busy || !status.online}
                          aria-label={`Go back to ${dayAndTime(b.created_at)}`}
                          onClick={() => setTarget({ file: b.file, at: b.created_at })}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </SettingsSection>

          <SettingsSection title="What a backup covers">
            <SettingsRow label="Included" description="Trips, customers, drivers, trucks, quotations, invoices and all finance, users, settings." />
            <SettingsRow label="Not included" description="Uploaded photos and documents. Going back leaves the files as they are now, so a file deleted since then does not return." />
            <SettingsRow label="Deleted one thing by mistake?" description="Use the recycle bin. Going back changes everything for everyone." />
          </SettingsSection>
        </>
      )}

      <ConfirmModal
        isOpen={naming}
        onClose={() => setNaming(false)}
        onConfirm={() => create.mutate()}
        title="Back up now?"
        message="Everyone can keep working while it is made."
        confirmLabel="Back up"
        isLoading={create.isPending}
      >
        <label htmlFor="backup-note" className="mb-1 block text-xs font-semibold text-foreground">Name (optional)</label>
        <Input id="backup-note" value={note} maxLength={80} onChange={(e) => setNote(e.target.value)} placeholder="Before changing the rates" className="h-9 text-sm" />
      </ConfirmModal>

      {target && (
        <GoBackDialog
          target={target}
          undoDays={status?.undo_days ?? 3}
          onClose={() => setTarget(null)}
          onStarted={() => {
            setTarget(null);
            queryClient.invalidateQueries({ queryKey: ['backups'] });
          }}
        />
      )}
    </SettingsPage>
  );
}

/** Progress of a restore, or why it stopped. */
function GoingBack({ job }: { job: BackupJob }) {
  if (job.phase === 'failed') {
    return (
      <SettingsSection title="Going back didn’t work">
        <p className="flex items-center gap-2 text-sm text-red-600"><StatusDot tone="red" /> {job.error}.</p>
      </SettingsSection>
    );
  }
  // An undo has its copy at hand already: nothing to save or load.
  const steps = job.type === 'undo' ? STEPS.slice(2) : STEPS;
  const at = steps.findIndex((s) => s.phase === job.phase);
  return (
    <SettingsSection
      title={job.type === 'undo' ? 'Undoing' : `Going back to ${job.backup_at ? dayAndTime(job.backup_at) : 'the backup'}`}
      description="Anything saved from now on is lost when it switches over, so ask everyone to pause. The system stops for about a minute at the end."
    >
      <ol className="space-y-2">
        {steps.map((s, i) => (
          <li key={s.phase} className={cn('flex items-center gap-2 text-sm', i > at ? 'text-muted-foreground' : 'text-foreground')} aria-current={i === at ? 'step' : undefined}>
            <span className="flex size-4 shrink-0 items-center justify-center">
              {i < at ? <Check className="size-4 text-[#16A34A]" /> : i === at ? <Loader2 className="size-4 animate-spin" /> : <StatusDot tone="gray" />}
            </span>
            {s.label}
          </li>
        ))}
      </ol>
    </SettingsSection>
  );
}

const THINGS: [string, string, string][] = [
  ['trips', 'trip', 'trips'], ['invoices', 'invoice', 'invoices'], ['payments', 'payment', 'payments'], ['expenses', 'expense', 'expenses'],
  ['quotations', 'quotation', 'quotations'], ['customers', 'customer', 'customers'], ['drivers', 'driver', 'drivers'], ['documents', 'document', 'documents'],
];

/** Says exactly what would be lost, then asks for the words. */
function GoBackDialog({ target, undoDays, onClose, onStarted }: { target: { file: string; at: string }; undoDays: number; onClose: () => void; onStarted: () => void }) {
  const [typed, setTyped] = useState('');
  const undo = target.file === 'undo';
  const impact = useQuery({ queryKey: ['backup-impact', target.file], queryFn: () => backupService.impact(target.file), gcTime: 0, retry: false });
  const go = useMutation({
    mutationFn: () => backupService.goBack(target.file, typed.trim().toUpperCase()),
    onSuccess: onStarted,
    onError: (err) => toast.error(errorText(err, 'Couldn’t start going back')),
  });

  const lost = impact.data ? THINGS.filter(([k]) => impact.data.added[k as keyof typeof impact.data.added] > 0).map(([k, one, many]) => {
    const n = impact.data.added[k as keyof typeof impact.data.added];
    return `${n} ${n === 1 ? one : many}`;
  }) : [];
  const blocked = Boolean(impact.data?.zatca_sent);
  const ready = Boolean(impact.data) && !blocked && typed.trim().toUpperCase() === CONFIRM_WORDS;

  return (
    <ConfirmModal
      isOpen
      onClose={onClose}
      onConfirm={() => ready && go.mutate()}
      title={undo ? 'Undo going back?' : `Go back to ${dayAndTime(target.at)}?`}
      message={undo ? 'The system returns to the data from just before it was switched.' : 'The whole system returns to how it was then, for everyone.'}
      confirmLabel={undo ? 'Undo' : 'Go back'}
      isDestructive
      isLoading={go.isPending}
      confirmDisabled={!ready}
    >
      <div className="space-y-3 text-sm">
        {impact.isLoading ? (
          <p className="text-muted-foreground">Checking what was added since then…</p>
        ) : !impact.data ? (
          <p className="text-red-600">{errorText(impact.error, 'Couldn’t work out what would be lost.')}</p>
        ) : blocked ? (
          <p className="text-red-600">Not possible: {impact.data.zatca_sent} e-invoice(s) were sent to ZATCA after this time, and ZATCA keeps them.</p>
        ) : (
          <>
            <p className="text-foreground">
              {lost.length ? <><span className="font-semibold">Added since then and removed:</span> {lost.join(', ')}.</> : 'No new trips, invoices or other records since then.'}{' '}
              Every edit made since then is undone too.
            </p>
            <p className="text-xs text-muted-foreground">Today’s data is saved first, and you can undo this for {undoDays} days.</p>
            <div>
              <label htmlFor="go-back-confirm" className="mb-1 block text-xs font-semibold text-foreground">Type {CONFIRM_WORDS} to confirm</label>
              <Input id="go-back-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="h-9 text-sm" />
            </div>
          </>
        )}
      </div>
    </ConfirmModal>
  );
}
