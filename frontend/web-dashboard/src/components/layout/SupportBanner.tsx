import { useEffect, useState } from 'react';
import { LifeBuoy } from 'lucide-react';
import { authStore } from '@/store/authStore';
import { supportService } from '@/services/supportService';

/**
 * Shown on every page while signed in through a Linaul support session: who, why, until when, and
 * that the company's admins see everything done. "End session" signs out at once.
 */
export default function SupportBanner() {
  const support = authStore.getUser()?.support;
  const [now, setNow] = useState(() => Date.now());
  const [ending, setEnding] = useState(false);
  useEffect(() => {
    if (!support) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [support]);
  if (!support) return null;

  const ends = new Date(support.ends_at);
  const minutesLeft = Math.max(0, Math.round((ends.getTime() - now) / 60_000));
  const end = async () => {
    setEnding(true);
    try { await supportService.endOwn(); } catch { /* the session may already be over */ }
    authStore.clearSession();
    window.location.href = '/login';
  };

  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-2 text-[13px] text-amber-900">
      <LifeBuoy className="h-4 w-4 shrink-0" />
      <span className="font-semibold">Linaul support ({support.staff_name})</span>
      <span className="min-w-0 truncate">“{support.reason}”</span>
      <span className="tabular-nums">Ends {ends.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {minutesLeft} min left</span>
      <span className="hidden md:inline text-amber-800/80">Everything you do is recorded and shown to this company’s admins.</span>
      <button type="button" onClick={end} disabled={ending}
        className="ml-auto rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-60">
        {ending ? 'Ending…' : 'End session'}
      </button>
    </div>
  );
}
