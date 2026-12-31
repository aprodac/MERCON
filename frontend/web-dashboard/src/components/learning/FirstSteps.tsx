import { Check, Play, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { usePermissions } from '@/hooks/usePermissions';
import { FIRST_STEPS } from '@/lib/learning/guides';
import { hideFirstSteps, startTour, useFirstSteps } from '@/lib/learning/helpStore';
import { HELP_PAGES, type HelpPage } from '@/lib/learning/learning';
import { useLearningVideos } from '@/lib/learning/useLearningVideos';
import { cn } from '@/lib/utils';

/** New here? A short walkthrough of the pages this person uses most. On Home until finished or hidden. */
export default function FirstSteps({ canHide = false }: { canHide?: boolean }) {
  const navigate = useNavigate();
  const { userRole, isSuperAdmin } = usePermissions();
  const { enabled, access } = useLearningVideos();
  const { seen, hidden } = useFirstSteps();
  const steps = FIRST_STEPS[userRole === 'Admin' || isSuperAdmin ? 'Admin' : 'Operator'].flatMap(({ page, why }) => {
    const p = HELP_PAGES.find((x) => x.id === page);
    return p && access(p) === 'visible' ? [{ page: p, why }] : [];
  });
  const left = steps.filter((s) => !seen.includes(s.page.id));
  if (!enabled || (canHide && (hidden || left.length === 0))) return null;

  const start = (p: HelpPage) => { startTour(p.id); navigate(p.path); };

  return (
    <section className="rounded-2xl border border-black/[0.06] bg-card p-4 shadow-sm dark:border-white/10">
      <div className="mb-3 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-foreground">New here? Start with these pages</h2>
          <p className="text-xs text-muted-foreground">Click a page and we show you around it. {steps.length - left.length} of {steps.length} done.</p>
        </div>
        {canHide && (
          <button type="button" onClick={hideFirstSteps} aria-label="Hide the first steps" title="Hide. You find them again in Learning." className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"><X size={16} /></button>
        )}
      </div>
      <ol className="-mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4">
        {steps.map(({ page, why }) => {
          const ok = seen.includes(page.id);
          return (
            <li key={page.id} className="w-52 shrink-0 sm:w-auto">
              <button type="button" onClick={() => start(page)} className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl border border-black/[0.06] p-2.5 text-left transition-colors hover:border-brand/40 dark:border-white/10">
                <span className={cn('grid size-7 shrink-0 place-items-center rounded-full', ok ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-brand/10 text-brand')}>
                  {ok ? <Check size={14} strokeWidth={3} aria-label="Done" /> : <Play size={12} fill="currentColor" />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold text-foreground">{page.label}</span>
                  <span className="block truncate text-xs text-muted-foreground">{why}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
