import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, GraduationCap, MessageSquarePlus, MousePointerClick, Play, Plus, X } from 'lucide-react';
import Btn from '@/components/ui/Btn';
import { iconToneOnLight } from '@/config/navigation';
import { usePermissions } from '@/hooks/usePermissions';
import { openFeedback } from '@/lib/feedback/feedback';
import { PAGE_GUIDES } from '@/lib/learning/guides';
import { closeHelp, openHelp, startTour, useHelp } from '@/lib/learning/helpStore';
import { resolveFileUrl } from '@/lib/documents';
import { LANGUAGE_LABELS, clock, helpPageFor, videosFor, type HelpVideo } from '@/lib/learning/learning';
import { useLearningVideos } from '@/lib/learning/useLearningVideos';
import { cn } from '@/lib/utils';
import AreaIcon from './AreaIcon';
import { GuideTasks, GuideWords } from './GuideText';
import VideoFormDialog from './VideoFormDialog';
import VideoPlayer from './VideoPlayer';
import VideoRow from './VideoRow';

const RELATED_SHOWN = 4;

/**
 * Help beside the page, not over it: people follow the video while they work. The list changes with the
 * page; an open video stays when they go to another page. `floating`: for screens without the app frame.
 */
export default function HelpPanel({ floating = false }: { floating?: boolean }) {
  const { pathname } = useLocation();
  const { open, videoId, videoAt } = useHelp();
  const [adding, setAdding] = useState(false);
  const { videos, enabled, isLoading, isError, refetch } = useLearningVideos();
  const { userRole, isSuperAdmin } = usePermissions();
  const canManage = userRole === 'Admin' || isSuperAdmin;

  if (!open || !enabled) return null;

  const page = helpPageFor(pathname);
  const { own, related } = videosFor(page, videos);
  const video = videos.find((v) => v.versions.some((x) => x.id === videoId));
  const guide = page && PAGE_GUIDES[page.id];
  // The one to see first: not watched yet, else the first.
  const hero = own.find((v) => !v.watched) ?? own[0];
  const rest = own.filter((v) => v !== hero);
  const canTour = !!guide?.parts && page?.path === pathname;
  const row = (v: (typeof videos)[number]) => <VideoRow key={v.id} video={v} onOpen={() => openHelp(v.id)} />;

  return (
    <aside
      aria-label="Help"
      onKeyDown={(e) => { if (e.key === 'Escape') closeHelp(); }}
      className={cn(
        'fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-black/[0.06] bg-card shadow-xl dark:border-white/10 sm:w-[400px]',
        !floating && 'lg:relative lg:z-10 lg:shrink-0 lg:shadow-none',
      )}
    >
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-black/[0.06] px-3 dark:border-white/10">
        {video ? (
          <button type="button" onClick={() => openHelp()} className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm font-bold text-foreground hover:bg-muted">
            <ArrowLeft size={16} className="shrink-0" /> <span className="truncate">{page ? `Help: ${page.label}` : 'Help'}</span>
          </button>
        ) : (
          <h2 className="min-w-0 flex-1 truncate px-1.5 text-base font-bold text-foreground">{page ? `Help: ${page.label}` : 'Help'}</h2>
        )}
        <button type="button" onClick={closeHelp} aria-label="Close help" className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
          <X size={18} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-20">
        {video ? (
          <VideoPlayer key={video.id} video={video} startAt={videoAt} floating={floating} />
        ) : (
          <div className="space-y-6">
            <div className="space-y-3">
              {guide && (
                <div className="flex items-start gap-3">
                  <AreaIcon icon={page.icon} tone={iconToneOnLight(page)} />
                  <p className="min-w-0 self-center text-sm leading-relaxed text-foreground">{guide.about}</p>
                </div>
              )}
              {hero && <Hero video={hero} />}
              {/* Only on the page itself: leaving a half-filled form would lose it. */}
              {canTour && (
                <button type="button" onClick={() => startTour(page.id)} className="flex w-full cursor-pointer items-center gap-3 rounded-xl bg-brand/10 p-3 text-left transition-colors hover:bg-brand/15">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand text-white"><MousePointerClick size={17} /></span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-foreground">Show me around</span>
                    <span className="block text-xs text-muted-foreground">{guide.parts!.length} stops on this page</span>
                  </span>
                </button>
              )}
            </div>
            {guide?.tasks && <Section title="How to"><GuideTasks key={page?.id} guide={guide} /></Section>}
            {(isLoading || isError || !hero || rest.length > 0 || (canManage && page)) && <Section title={hero ? 'More videos for this page' : 'Videos for this page'}>
              {isLoading ? <div className="h-16 animate-pulse rounded-xl bg-muted" /> : isError ? (
                <div className="flex items-center gap-3 px-2 text-sm text-muted-foreground">
                  The videos could not be loaded.
                  <Btn label="Try again" variant="outline" size="sm" onClick={() => refetch()} />
                </div>
              ) : hero ? rest.map(row) : <p className="px-2 text-sm text-muted-foreground">There is no video for this page yet.</p>}
              {canManage && page && (
                <Btn className="mx-2 mt-2" label="Add a video for this page" icon={<Plus size={14} />} variant="outline" size="sm" onClick={() => setAdding(true)} />
              )}
            </Section>}
            {related.length > 0 && <Section title="Related videos">{related.slice(0, RELATED_SHOWN).map(row)}</Section>}
            {guide?.words && <Section title="What the words mean"><GuideWords guide={guide} /></Section>}
            <Section title="More help">
              <Link to="/learning" className={MORE}><GraduationCap size={16} /> All training videos</Link>
              <button type="button" onClick={openFeedback} className={MORE}><MessageSquarePlus size={16} /> Ask a question or report a problem</button>
            </Section>
          </div>
        )}
      </div>

      {adding && page && <VideoFormDialog pages={[page.id]} onClose={() => setAdding(false)} />}
    </aside>
  );
}

/** The page's video, large: the picture is the button. */
function Hero({ video }: { video: HelpVideo }) {
  return (
    <button type="button" onClick={() => openHelp(video.id)} className="group block w-full cursor-pointer overflow-hidden rounded-xl border border-black/[0.06] text-left transition-colors hover:border-brand/40 dark:border-white/10">
      <span className="relative grid aspect-video w-full place-items-center overflow-hidden bg-charcoal">
        {video.thumbnail_url && <img src={resolveFileUrl(video.thumbnail_url)} alt="" className="absolute inset-0 h-full w-full object-cover object-top opacity-80" />}
        <span className="relative grid size-12 place-items-center rounded-full bg-brand text-white transition-transform group-hover:scale-110 motion-reduce:transition-none"><Play size={20} fill="currentColor" className="ml-0.5" /></span>
        {video.duration_seconds > 0 && <span className="absolute bottom-2 right-2 rounded-md bg-charcoal-strong/85 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-white">{clock(video.duration_seconds)}</span>}
      </span>
      <span className="block p-3">
        <span className="block text-sm font-bold text-foreground group-hover:text-brand">{video.title}</span>
        <span className="block text-xs text-muted-foreground">{video.watched ? 'Watched' : video.steps.length > 0 ? `${video.steps.length} steps` : 'Watch the video'}{video.versions.length > 1 && ` · ${video.versions.map((v) => LANGUAGE_LABELS[v.language]).join(', ')}`}</span>
      </span>
    </button>
  );
}

const MORE = 'flex w-full cursor-pointer items-center gap-2 rounded-lg p-2 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 px-2 text-xs font-bold text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}
