import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { LifeBuoy, ShieldCheck } from 'lucide-react';
import { SettingsPage, SettingsSection } from '@/components/settings/SettingsKit';
import Btn from '@/components/ui/Btn';
import ConfirmModal from '@/components/ui/ConfirmModal';
import { supportService, type SupportSession } from '@/services/supportService';
import { cn } from '@/lib/utils';

const STATE: Record<SupportSession['state'], { label: string; cls: string }> = {
  active: { label: 'Signed in now', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300' },
  waiting: { label: 'Link sent', cls: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300' },
  ended: { label: 'Ended', cls: 'bg-muted text-muted-foreground' },
  expired: { label: 'Time ran out', cls: 'bg-muted text-muted-foreground' },
  unused: { label: 'Link not used', cls: 'bg-muted text-muted-foreground' },
};
const ENDED_BY: Record<string, string> = { staff: 'by Linaul', client: 'by your admin', platform: 'from the Control Center' };

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Settings → Support access (Admins): every time Linaul support opened this system, and ending one. */
export default function SupportAccessPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['support-sessions'], queryFn: supportService.list, refetchInterval: 60_000 });
  const [ending, setEnding] = useState<SupportSession | null>(null);
  const end = useMutation({
    mutationFn: (id: string) => supportService.end(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['support-sessions'] }); toast.success('Support session ended. Linaul support was signed out.'); setEnding(null); },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message || 'Could not end the session'),
  });
  const rows = q.data ?? [];
  const live = rows.filter((s) => s.state === 'active' || s.state === 'waiting');

  return (
    <SettingsPage
      title="Support access"
      description="When Linaul support needs to look at your system, a named person gets a sign-in that lasts a limited time, for a stated reason. Everything they do is recorded here, and you can end a session at any time."
    >
      <div className={cn('flex items-start gap-3 rounded-xl border px-4 py-3 text-sm', live.length ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200' : 'border-black/[0.06] dark:border-white/10 bg-card text-muted-foreground')}>
        {live.length ? <LifeBuoy className="h-5 w-5 shrink-0" /> : <ShieldCheck className="h-5 w-5 shrink-0 text-[#16A34A]" />}
        <p>{live.length ? `${live.length === 1 ? 'A support session is' : `${live.length} support sessions are`} open right now.` : 'No support session is open. Linaul can only sign in through a session you can see here.'}</p>
      </div>

      <SettingsSection title="Sessions" flush>
        {q.isLoading ? <div className="h-32 animate-pulse" /> : rows.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-foreground">Linaul support has never opened your system.</p>
        ) : (
          <ul className="divide-y divide-black/[0.05] dark:divide-white/10 border-t border-black/[0.05] dark:border-white/10">
            {rows.map((s) => (
              <li key={s.id} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">{s.staff_name}</span>
                    {s.staff_email && <span className="text-xs text-muted-foreground">{s.staff_email}</span>}
                    <span className={cn('rounded-full px-2 py-px text-[11px] font-bold', STATE[s.state].cls)}>{STATE[s.state].label}</span>
                  </div>
                  <p className="text-[13px] text-foreground/90">“{s.reason}”</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {s.signed_in_at ? `Signed in ${when(s.signed_in_at)}` : `Link made ${when(s.created_at)}`}
                    {s.ended_at ? ` · ended ${when(s.ended_at)}${s.ended_by ? ` ${ENDED_BY[s.ended_by] ?? ''}` : ''}` : ` · until ${when(s.ends_at)}`}
                    {` · ${s.actions} change${s.actions === 1 ? '' : 's'} recorded`}
                  </p>
                </div>
                {(s.state === 'active' || s.state === 'waiting') && (
                  <Btn label="End now" variant="outline" size="sm" onClick={() => setEnding(s)} />
                )}
              </li>
            ))}
          </ul>
        )}
      </SettingsSection>
      <p className="text-xs text-muted-foreground">The changes made in a session are in the audit log, marked with the person’s name.</p>

      <ConfirmModal isOpen={!!ending} onClose={() => setEnding(null)} isDestructive confirmLabel="End session" isLoading={end.isPending}
        title={`End ${ending?.staff_name ?? ''}’s support session?`} message="They are signed out at once, and the link stops working."
        onConfirm={() => ending && end.mutate(ending.id)} />
    </SettingsPage>
  );
}
