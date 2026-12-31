import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, Languages, Pencil, Play, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import DashboardLayout from '@/components/layout/DashboardLayout';
import AreaIcon from '@/components/learning/AreaIcon';
import FirstSteps from '@/components/learning/FirstSteps';
import VideoFormDialog from '@/components/learning/VideoFormDialog';
import VideoRow from '@/components/learning/VideoRow';
import Btn from '@/components/ui/Btn';
import ConfirmModal from '@/components/ui/ConfirmModal';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { iconToneOnLight } from '@/config/navigation';
import { usePermissions } from '@/hooks/usePermissions';
import { extractApiErrorMessage } from '@/lib/api';
import { resolveFileUrl } from '@/lib/documents';
import { PAGE_GUIDES } from '@/lib/learning/guides';
import { openHelp } from '@/lib/learning/helpStore';
import { APP_LABELS, GENERAL_AREA, HELP_PAGES, areaLook, clock, dashboardVideos, pageArea, LANGUAGE_LABELS, pagesOf, videosByArea, type HelpPage, type HelpVideo } from '@/lib/learning/learning';
import { LEARNING_KEY, useLearningVideos } from '@/lib/learning/useLearningVideos';
import { matchesSearch } from '@/lib/search';
import { cn } from '@/lib/utils';
import { learningService, type LearningApp, type LearningVideo } from '@/services/learningService';

const CARD = 'rounded-2xl border border-black/[0.06] bg-card shadow-sm dark:border-white/10';

interface Area { name: string; videos: HelpVideo[]; guides: HelpPage[] }

type Form = { video?: LearningVideo; original?: HelpVideo; pages?: string[] };

export default function LearningPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { userRole, isSuperAdmin } = usePermissions();
  const canManage = userRole === 'Admin' || isSuperAdmin;
  const { videos, access, isLoading, isError, refetch } = useLearningVideos();
  const [search, setSearch] = useState('');
  const [app, setApp] = useState<LearningApp>('web');
  const [picked, setPicked] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [deleting, setDeleting] = useState<HelpVideo | null>(null);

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

  // One card per part of the software: its videos, and the guides of its pages.
  const areas = useMemo((): Area[] => {
    const groups = videosByArea(shown.filter((v) =>
      matchesSearch(search, [v.title, v.description, ...v.steps.map((s) => s.title), ...pagesOf(v).map((p) => p.label)])));
    // The guides are about the dashboard; the phone app has its own.
    const guides = app !== 'web' ? [] : HELP_PAGES.filter((p) => {
      const g = PAGE_GUIDES[p.id];
      return g && access(p) === 'visible' && matchesSearch(search, [p.label, g.about, ...(g.tasks ?? []).map((t) => t.title), ...(g.words ?? []).map(([w]) => w)]);
    });
    return [GENERAL_AREA, ...new Set(HELP_PAGES.map(pageArea))]
      .map((name) => ({ name, videos: groups.find((g) => g.area === name)?.videos ?? [], guides: guides.filter((p) => pageArea(p) === name) }))
      .filter((x) => x.videos.length + x.guides.length > 0);
  }, [shown, app, access, search]);

  const upNext = shown.find((v) => !v.watched);
  const open = areas.find((x) => x.name === picked) ?? areas.find((x) => x.videos.some((v) => v.id === upNext?.id)) ?? areas[0];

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
            <Tabs value={app} onValueChange={(v) => { setApp(v as LearningApp); setPicked(null); }}>
              <TabsList>
                {apps.map((a) => <TabsTrigger key={a} value={a}>{APP_LABELS[a]}</TabsTrigger>)}
              </TabsList>
            </Tabs>
          )}
          {canManage && <Btn label="Add video" icon={<Plus size={14} />} onClick={() => setForm({})} />}
        </div>

        {isLoading ? (
          <div className="h-40 animate-pulse rounded-2xl bg-card" />
        ) : isError ? (
          <div className={`${CARD} px-5 py-10 text-center`}>
            <p className="mb-3 text-sm text-muted-foreground">The videos could not be loaded.</p>
            <Btn label="Try again" variant="outline" size="sm" onClick={() => refetch()} />
          </div>
        ) : (
          <>
            {!search && (upNext ? (
              <button type="button" onClick={() => openHelp(upNext.id)} className={`${CARD} group flex w-full cursor-pointer items-center gap-4 p-3 text-left transition-colors hover:border-brand/40`}>
                <span className="relative grid h-24 w-36 shrink-0 place-items-center overflow-hidden rounded-xl bg-charcoal sm:w-44">
                  {upNext.thumbnail_url && <img src={resolveFileUrl(upNext.thumbnail_url)} alt="" className="absolute inset-0 h-full w-full object-cover object-top opacity-80" />}
                  <span className="relative grid size-11 place-items-center rounded-full bg-brand text-white transition-transform group-hover:scale-110 motion-reduce:transition-none"><Play size={18} fill="currentColor" className="ml-0.5" /></span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-bold text-brand">{watched > 0 ? 'Continue' : 'Start here'}</span>
                  <span className="block text-base font-bold text-foreground">{upNext.title}</span>
                  <span className="line-clamp-1 text-sm text-muted-foreground">{upNext.description || clock(upNext.duration_seconds)}</span>
                  <span className="mt-2 flex items-center gap-2.5 text-xs text-muted-foreground">
                    <Progress value={(watched / shown.length) * 100} className="min-w-0 max-w-48 flex-1" aria-label="Videos watched" />
                    <span className="whitespace-nowrap">{watched} of {shown.length} watched</span>
                  </span>
                </span>
              </button>
            ) : shown.length > 0 ? (
              <p className={`${CARD} flex items-center gap-2.5 px-4 py-3 text-sm font-semibold text-foreground`}>
                <span className="grid size-7 place-items-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"><Check size={15} strokeWidth={3} /></span>
                You have watched all {shown.length} videos.
              </p>
            ) : (
              <p className={`${CARD} px-5 py-6 text-center text-sm text-muted-foreground`}>
                {canManage ? 'No training videos yet. Add the first one, or pick a page below.' : 'No training videos yet.'}
              </p>
            ))}

            {!search && areas.length > 1 && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                {areas.map((x) => <AreaCard key={x.name} area={x} active={x === open} onPick={() => setPicked(x.name)} />)}
              </div>
            )}

            {search && areas.length === 0 && <p className={`${CARD} px-5 py-10 text-center text-sm text-muted-foreground`}>Nothing matches. Try another word.</p>}
            {(search ? areas : open ? [open] : []).map((x) => (
              <section key={x.name} aria-label={x.name} className={`${CARD} p-3`}>
                <h2 className="px-2 pb-2 pt-1 text-sm font-bold text-foreground">{x.name}</h2>
                {x.videos.length > 0 && (
                  <ul className="grid gap-1 md:grid-cols-2">
                    {x.videos.map((v) => (
                      <li key={v.id} className="flex min-w-0 items-center">
                        <VideoRow video={v} onOpen={() => openHelp(v.id)} />
                        {canManage && (
                          <>
                            {v.versions.length < Object.keys(LANGUAGE_LABELS).length && <IconButton label={`Add another language of ${v.title}`} onClick={() => setForm({ original: v })}><Languages size={14} /></IconButton>}
                            <IconButton label={`Edit ${v.title}`} onClick={() => setForm({ video: v })}><Pencil size={14} /></IconButton>
                            <IconButton label={`Delete ${v.title}`} onClick={() => setDeleting(v)}><Trash2 size={14} /></IconButton>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {x.guides.length > 0 && (
                  <>
                    <h3 className={cn('px-2 pb-1 text-xs font-bold text-muted-foreground', x.videos.length > 0 && 'mt-2 border-t border-black/[0.06] pt-3 dark:border-white/10')}>Page guides</h3>
                    <ul className="grid gap-1 md:grid-cols-2">
                      {x.guides.map((p) => (
                        <li key={p.id}>
                          <button type="button" onClick={() => { openHelp(); navigate(p.path); }} className="flex w-full cursor-pointer items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-muted">
                            <AreaIcon icon={p.icon} tone={iconToneOnLight(p)} className="size-9" />
                            <span className="min-w-0">
                              <span className="block text-sm font-semibold text-foreground">{p.label}</span>
                              <span className="line-clamp-1 text-xs text-muted-foreground">{PAGE_GUIDES[p.id].about}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            ))}
            {!search && app === 'web' && <FirstSteps />}
          </>
        )}

        {canManage && !isLoading && !isError && missing.length > 0 && (
          <details className={`${CARD} group`}>
            <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-bold text-foreground [&::-webkit-details-marker]:hidden">
              <span className="flex-1">Pages without a dashboard video ({missing.length}) <span className="font-normal text-muted-foreground">· only Admins see this</span></span>
              <ChevronDown size={16} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <div className="flex flex-wrap gap-2 px-4 pb-4">
              {missing.map((p) => (
                <button key={p.id} type="button" onClick={() => setForm({ pages: [p.id] })} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-black/[0.08] px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand/40 hover:text-brand dark:border-white/10">
                  <p.icon size={13} /> {p.label}
                </button>
              ))}
            </div>
          </details>
        )}
      </div>

      {form && <VideoFormDialog {...form} onClose={() => setForm(null)} />}
      <ConfirmModal
        isOpen={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
        title="Delete this video?"
        message={`"${deleting?.title ?? ''}"${deleting && deleting.versions.length > 1 ? ` in ${LANGUAGE_LABELS[deleting.language]}` : ''} is removed for everyone. This cannot be undone.`}
        confirmLabel="Delete video"
        isDestructive
        isLoading={remove.isPending}
      />
    </DashboardLayout>
  );
}

function AreaCard({ area, active, onPick }: { area: Area; active: boolean; onPick: () => void }) {
  const { icon, tone } = areaLook(area.name);
  const total = area.videos.length;
  const done = area.videos.filter((v) => v.watched).length;
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onPick}
      className={cn(CARD, 'flex cursor-pointer flex-col gap-2 p-3 text-left transition-colors hover:border-brand/40', active && 'border-brand ring-1 ring-brand dark:border-brand')}
    >
      <span className="flex items-start justify-between">
        <AreaIcon icon={icon} tone={tone} />
        {total > 0 && done === total && <span className="grid size-6 place-items-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"><Check size={13} strokeWidth={3} aria-label="All watched" /></span>}
      </span>
      <span className="text-sm font-bold leading-tight text-foreground">{area.name.replace('Finance: ', '')}</span>
      <span className="mt-auto w-full space-y-1.5 text-xs text-muted-foreground">
        {total > 0 && <Progress value={(done / total) * 100} aria-label={`${area.name}: videos watched`} />}
        <span className="block">{total > 0 ? `${done} of ${total} watched` : `${area.guides.length} ${area.guides.length === 1 ? 'guide' : 'guides'}`}</span>
      </span>
    </button>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
      {children}
    </button>
  );
}
