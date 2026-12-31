import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import DashboardLayout from '@/components/layout/DashboardLayout';
import FirstSteps from '@/components/learning/FirstSteps';
import VideoFormDialog from '@/components/learning/VideoFormDialog';
import VideoRow from '@/components/learning/VideoRow';
import Btn from '@/components/ui/Btn';
import ConfirmModal from '@/components/ui/ConfirmModal';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { usePermissions } from '@/hooks/usePermissions';
import { extractApiErrorMessage } from '@/lib/api';
import { PAGE_GUIDES } from '@/lib/learning/guides';
import { openHelp } from '@/lib/learning/helpStore';
import { APP_LABELS, HELP_PAGES, dashboardVideos, pagesOf, videosByArea } from '@/lib/learning/learning';
import { LEARNING_KEY, useLearningVideos } from '@/lib/learning/useLearningVideos';
import { matchesSearch } from '@/lib/search';
import { learningService, type LearningApp, type LearningVideo } from '@/services/learningService';

const CARD = 'rounded-2xl border border-black/[0.06] bg-card shadow-sm dark:border-white/10';

type Form = { video?: LearningVideo; pages?: string[] };

export default function LearningPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { userRole, isSuperAdmin } = usePermissions();
  const canManage = userRole === 'Admin' || isSuperAdmin;
  const { videos, access, isLoading, isError, refetch } = useLearningVideos();
  const [search, setSearch] = useState('');
  const [app, setApp] = useState<LearningApp>('web');
  const [form, setForm] = useState<Form | null>(null);
  const [deleting, setDeleting] = useState<LearningVideo | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => learningService.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: LEARNING_KEY });
      toast.success('Video deleted');
      setDeleting(null);
    },
    onError: (err) => { toast.error(extractApiErrorMessage(err)); },
  });

  const apps = (Object.keys(APP_LABELS) as LearningApp[]).filter((a) => a === app || videos.some((v) => v.app === a));
  const shown = useMemo(() => videos.filter((v) => v.app === app), [videos, app]);
  const watched = shown.filter((v) => v.watched).length;
  const groups = useMemo(() => videosByArea(shown.filter((v) =>
    matchesSearch(search, [v.title, v.description, ...v.steps.map((s) => s.title), ...pagesOf(v).map((p) => p.label)]))), [shown, search]);

  const guides = useMemo(() => HELP_PAGES.filter((p) => {
    const g = PAGE_GUIDES[p.id];
    return g && access(p) === 'visible' && matchesSearch(search, [p.label, g.about, ...(g.tasks ?? []).map((t) => t.title), ...(g.words ?? []).map(([w]) => w)]);
  }), [access, search]);

  const missing = useMemo(() => {
    const covered = new Set(dashboardVideos(videos).flatMap((v) => v.pages));
    return HELP_PAGES.filter((p) => access(p) === 'visible' && !covered.has(p.id));
  }, [videos, access]);

  return (
    <DashboardLayout active="learning" title="Learning">
      <div className="mx-auto w-full max-w-[1040px] space-y-5 px-4 pb-10 pt-5 animate-fade-in sm:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[200px] flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="What do you want to do? For example: invoice" aria-label="Search videos and guides" className="pl-9" />
          </div>
          {apps.length > 1 && (
            <Tabs value={app} onValueChange={(v) => setApp(v as LearningApp)}>
              <TabsList>
                {apps.map((a) => <TabsTrigger key={a} value={a}>{APP_LABELS[a]}</TabsTrigger>)}
              </TabsList>
            </Tabs>
          )}
          {canManage && <Btn label="Add video" icon={<Plus size={14} />} onClick={() => setForm({})} />}
        </div>

        {!search && <FirstSteps />}

        {isLoading ? (
          <div className="h-40 animate-pulse rounded-2xl bg-card" />
        ) : isError ? (
          <div className={`${CARD} px-5 py-10 text-center`}>
            <p className="mb-3 text-sm text-muted-foreground">The videos could not be loaded.</p>
            <Btn label="Try again" variant="outline" size="sm" onClick={() => refetch()} />
          </div>
        ) : shown.length === 0 ? (
          <p className={`${CARD} px-5 py-10 text-center text-sm text-muted-foreground`}>
            {canManage ? 'No training videos yet. Add the first one, or pick a page below.' : 'No training videos yet.'}
          </p>
        ) : (
          <>
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <Progress value={(watched / shown.length) * 100} className="w-40 shrink-0 sm:w-60" aria-label="Videos watched" />
              You have watched {watched} of {shown.length}
            </div>
            {groups.length === 0 && <p className={`${CARD} px-5 py-10 text-center text-sm text-muted-foreground`}>No video matches. Try another word.</p>}
            {groups.map((g) => (
              <section key={g.area}>
                <h2 className="mb-2 text-sm font-bold text-foreground">{g.area}</h2>
                <ul className={`${CARD} grid gap-1 p-2 md:grid-cols-2`}>
                  {g.videos.map((v) => (
                    <li key={v.id} className="flex min-w-0 items-center">
                      <VideoRow video={v} onOpen={() => openHelp(v.id)} />
                      {canManage && (
                        <>
                          <IconButton label={`Edit ${v.title}`} onClick={() => setForm({ video: v })}><Pencil size={14} /></IconButton>
                          <IconButton label={`Delete ${v.title}`} onClick={() => setDeleting(v)}><Trash2 size={14} /></IconButton>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </>
        )}

        {guides.length > 0 && (
          <section>
            <h2 className="text-sm font-bold text-foreground">Page guides</h2>
            <p className="mb-2 text-xs text-muted-foreground">What each page is for, with steps. Pick one to open the page with its guide.</p>
            <ul className={`${CARD} grid gap-1 p-2 md:grid-cols-2`}>
              {guides.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => { openHelp(); navigate(p.path); }} className="flex w-full cursor-pointer items-start gap-3 rounded-xl p-2.5 text-left transition-colors hover:bg-muted">
                    <p.icon size={17} className="mt-0.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-foreground">{p.label}</span>
                      <span className="line-clamp-2 text-xs text-muted-foreground">{PAGE_GUIDES[p.id].about}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {canManage && !isLoading && !isError && missing.length > 0 && (
          <section>
            <h2 className="text-sm font-bold text-foreground">Pages without a dashboard video ({missing.length})</h2>
            <p className="mb-2 text-xs text-muted-foreground">Only Admins see this list. Pick a page to add its video.</p>
            <div className={`${CARD} flex flex-wrap gap-2 p-4`}>
              {missing.map((p) => (
                <button key={p.id} type="button" onClick={() => setForm({ pages: [p.id] })} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-black/[0.08] px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand/40 hover:text-brand dark:border-white/10">
                  <p.icon size={13} /> {p.label}
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      {form && <VideoFormDialog {...form} onClose={() => setForm(null)} />}
      <ConfirmModal
        isOpen={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
        title="Delete this video?"
        message={`"${deleting?.title ?? ''}" is removed for everyone. This cannot be undone.`}
        confirmLabel="Delete video"
        isDestructive
        isLoading={remove.isPending}
      />
    </DashboardLayout>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
      {children}
    </button>
  );
}
