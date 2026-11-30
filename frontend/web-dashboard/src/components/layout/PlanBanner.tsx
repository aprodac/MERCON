import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Lock, PauseCircle } from 'lucide-react';
import type { AccessInfo, LimitLevel } from '@mercon/shared-types';
import { api } from '@/lib/api';
import { authStore } from '@/store/authStore';

interface PlanSummary {
  plan: string | null; plan_label: string | null;
  limits: { drivers: number | null; users: number | null };
  usage: { drivers: number; users: number };
  levels: { drivers: LimitLevel; users: LimitLevel };
  trial_ends_at: string | null;
  access: AccessInfo;
}

const DISMISS_KEY = 'mercon.plan-banner.dismissed';
const days = (n: number | null) => (n === 1 ? '1 day' : `${n} days`);

/**
 * Linaul plan notices, on every page: trial ending, trial ended (grace), read-only, paused, and
 * (for Admins) a limit that is nearly or fully used. Rules: shared-types plans.ts; the server
 * enforces them, this only explains. Warnings can be hidden for the session; read-only and paused can't.
 */
export default function PlanBanner() {
  const user = authStore.getUser();
  const [dismissed, setDismissed] = useState(() => { try { return sessionStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; } });
  const q = useQuery({
    queryKey: ['settings', 'plan'],
    queryFn: async () => (await api.get('/settings/plan')).data.data as PlanSummary,
    enabled: !!user && !user.support && (user.role === 'Admin' || user.role === 'Operator'),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const err = (q.error as any)?.response?.data?.error?.code as string | undefined;

  if (err === 'COMPANY_SUSPENDED') {
    return <Bar tone="bad" icon={<PauseCircle className="h-4 w-4 shrink-0" />} text="This company’s account is paused. Nothing can be opened until Linaul switches it back on." />;
  }
  const p = q.data;
  if (!p) return null;
  const a = p.access;
  if (a.state === 'suspended') return <Bar tone="bad" icon={<PauseCircle className="h-4 w-4 shrink-0" />} text="This company’s account is paused. Contact Linaul." />;
  if (a.state === 'read_only') {
    return <Bar tone="bad" icon={<Lock className="h-4 w-4 shrink-0" />} text={a.trialOver ? 'The trial has ended: this account is read-only. You can view, print and export, but not add or change anything. Contact Linaul to choose a plan.' : 'This account is read-only for now: you can view, print and export, but not change anything. Contact Linaul.'} />;
  }

  const notes: string[] = [];
  if (a.state === 'grace') notes.push(`The trial has ended. Everything keeps working for ${days(a.daysLeft)}, then the account becomes read-only. Contact Linaul to choose a plan.`);
  if (a.state === 'trial_ending') notes.push(`Your trial ends in ${days(a.daysLeft)}. Contact Linaul to choose a plan; nothing is lost.`);
  if (user?.role === 'Admin') {
    const plan = p.plan_label ? `your ${p.plan_label} plan` : 'your plan';
    if (p.levels.drivers !== 'ok') notes.push(`Drivers: ${p.usage.drivers} of ${p.limits.drivers} on ${plan}${p.levels.drivers === 'near' ? '' : ' — no more can be added'}.`);
    if (p.levels.users !== 'ok') notes.push(`Office users: ${p.usage.users} of ${p.limits.users} on ${plan}${p.levels.users === 'near' ? '' : ' — no more can be added'}.`);
  }
  if (!notes.length || dismissed) return null;
  const hide = () => { setDismissed(true); try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch { /* private mode */ } };
  return <Bar tone="warn" icon={<AlertTriangle className="h-4 w-4 shrink-0" />} text={notes.join(' ')} onHide={a.state === 'grace' ? undefined : hide} />;
}

function Bar({ tone, icon, text, onHide }: { tone: 'warn' | 'bad'; icon: React.ReactNode; text: string; onHide?: () => void }) {
  return (
    <div role="status" className={tone === 'bad'
      ? 'flex items-center gap-2 border-b border-rose-200 bg-rose-50 px-4 py-2 text-[13px] font-medium text-rose-800'
      : 'flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-[13px] font-medium text-amber-900'}>
      {icon}<span className="min-w-0 flex-1">{text}</span>
      {onHide && <button type="button" onClick={onHide} className="shrink-0 rounded-md px-2 py-0.5 text-xs font-bold hover:bg-black/5">Hide</button>}
    </div>
  );
}
