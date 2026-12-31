import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, GraduationCap, MessageSquarePlus, MousePointerClick, Plus, X } from 'lucide-react';
import Btn from '@/components/ui/Btn';
import { usePermissions } from '@/hooks/usePermissions';
import { openFeedback } from '@/lib/feedback/feedback';
import { PAGE_GUIDES } from '@/lib/learning/guides';
import { closeHelp, openHelp, startTour, useHelp } from '@/lib/learning/helpStore';
import { helpPageFor, videosFor } from '@/lib/learning/learning';
import { useLearningVideos } from '@/lib/learning/useLearningVideos';
import { cn } from '@/lib/utils';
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
  const { open, videoId } = useHelp();
  const [adding, setAdding] = useState(false);
  const { videos, enabled, isLoading, isError, refetch } = useLearningVideos();
  const { userRole, isSuperAdmin } = usePermissions();
  const canManage = userRole === 'Admin' || isSuperAdmin;

  if (!open || !enabled) return null;

  const page = helpPageFor(pathname);
  const { own, related } = videosFor(page, videos);
  const video = videos.find((v) => v.id === videoId);
  const guide = page && PAGE_GUIDES[page.id];
  const row = (v: (typeof videos)[number]) => <VideoRow key={v.id} video={v} onOpen={() => openHelp(v.id)} />;

  return (
    <aside
      aria-label="Help"
      onKeyDown={(e) => { if (e.key === 'Escape') closeHelp(); }}
      className={cn(
        'fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-black/[0.06] bg-card shadow-xl dark:border-white/10 sm:w-[380px]',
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

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {video ? (
          <VideoPlayer key={video.id} video={video} />
        ) : (
          <div className="space-y-6">
            {guide && (
              <div className="space-y-3 px-2">
                <p className="text-sm leading-relaxed text-foreground">{guide.about}</p>
                {/* Only on the page itself: leaving a half-filled form would lose it. */}
                {guide.parts && page.path === pathname && <Btn label="Show me around" icon={<MousePointerClick size={14} />} size="sm" onClick={() => startTour(page.id)} />}
              </div>
            )}
            {guide?.tasks && <Section title="How to"><GuideTasks key={page?.id} guide={guide} /></Section>}
            <Section title="Videos for this page">
              {isLoading ? <div className="h-16 animate-pulse rounded-xl bg-muted" /> : isError ? (
                <div className="flex items-center gap-3 px-2 text-sm text-muted-foreground">
                  The videos could not be loaded.
                  <Btn label="Try again" variant="outline" size="sm" onClick={() => refetch()} />
                </div>
              ) : own.length > 0 ? own.map(row) : <p className="px-2 text-sm text-muted-foreground">There is no video for this page yet.</p>}
              {canManage && page && (
                <Btn className="mx-2 mt-2" label="Add a video for this page" icon={<Plus size={14} />} variant="outline" size="sm" onClick={() => setAdding(true)} />
              )}
            </Section>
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

const MORE = 'flex w-full cursor-pointer items-center gap-2 rounded-lg p-2 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 px-2 text-xs font-bold text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}
