import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, GraduationCap, MessageSquarePlus, Plus, X } from 'lucide-react';
import Btn from '@/components/ui/Btn';
import { usePermissions } from '@/hooks/usePermissions';
import { openFeedback } from '@/lib/feedback/feedback';
import { HELP_EVENT, helpPageFor, videosFor } from '@/lib/learning/learning';
import { useLearningVideos } from '@/lib/learning/useLearningVideos';
import { cn } from '@/lib/utils';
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
  const [open, setOpen] = useState(false);
  const [videoId, setVideoId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { videos, enabled, isLoading, isError, refetch } = useLearningVideos();
  const { userRole, isSuperAdmin } = usePermissions();
  const canManage = userRole === 'Admin' || isSuperAdmin;

  useEffect(() => {
    const onHelp = (e: Event) => {
      const id = (e as CustomEvent<string | undefined>).detail;
      if (id) { setVideoId(id); setOpen(true); }
      // The button also closes the panel.
      else setOpen((o) => !o);
    };
    window.addEventListener(HELP_EVENT, onHelp);
    return () => window.removeEventListener(HELP_EVENT, onHelp);
  }, []);

  if (!open || !enabled) return null;

  const page = helpPageFor(pathname);
  const { own, related } = videosFor(page, videos);
  const video = videos.find((v) => v.id === videoId);
  const close = () => { setOpen(false); setVideoId(null); };
  const row = (v: (typeof videos)[number]) => <VideoRow key={v.id} video={v} onOpen={() => setVideoId(v.id)} />;

  return (
    <aside
      aria-label="Help"
      onKeyDown={(e) => { if (e.key === 'Escape') close(); }}
      className={cn(
        'fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-black/[0.06] bg-card shadow-xl dark:border-white/10 sm:w-[380px]',
        !floating && 'lg:relative lg:z-10 lg:shrink-0 lg:shadow-none',
      )}
    >
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-black/[0.06] px-3 dark:border-white/10">
        {video ? (
          <button type="button" onClick={() => setVideoId(null)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm font-bold text-foreground hover:bg-muted">
            <ArrowLeft size={16} className="shrink-0" /> <span className="truncate">{page ? `Help: ${page.label}` : 'Help'}</span>
          </button>
        ) : (
          <h2 className="min-w-0 flex-1 truncate px-1.5 text-base font-bold text-foreground">{page ? `Help: ${page.label}` : 'Help'}</h2>
        )}
        <button type="button" onClick={close} aria-label="Close help" className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
          <X size={18} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {video ? (
          <VideoPlayer key={video.id} video={video} />
        ) : isLoading ? (
          <div className="h-40 animate-pulse rounded-xl bg-muted" />
        ) : isError ? (
          <div className="space-y-3 py-8 text-center text-sm text-muted-foreground">
            <p>The videos could not be loaded.</p>
            <Btn label="Try again" variant="outline" size="sm" onClick={() => refetch()} />
          </div>
        ) : (
          <div className="space-y-6">
            <Section title="Videos for this page">
              {own.length > 0 ? own.map(row) : <p className="px-2 text-sm text-muted-foreground">There is no video for this page yet.</p>}
              {canManage && page && (
                <Btn className="mx-2 mt-2" label="Add a video for this page" icon={<Plus size={14} />} variant="outline" size="sm" onClick={() => setAdding(true)} />
              )}
            </Section>
            {related.length > 0 && <Section title="Related videos">{related.slice(0, RELATED_SHOWN).map(row)}</Section>}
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
