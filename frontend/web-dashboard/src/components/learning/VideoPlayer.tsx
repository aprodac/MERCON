import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Crosshair, RotateCcw } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import Btn from '@/components/ui/Btn';
import { extractApiErrorMessage } from '@/lib/api';
import { resolveFileUrl } from '@/lib/documents';
import { isTopLevelPath } from '@/config/navigation';
import { openHelp, setVideoLanguage, showSpot, startTour } from '@/lib/learning/helpStore';
import { APP_LABELS, LANGUAGE_LABELS, clock, helpPageFor, pageOfStep, type HelpPage, type HelpVideo } from '@/lib/learning/learning';
import { LEARNING_KEY, useLearningVideos } from '@/lib/learning/useLearningVideos';
import { cn } from '@/lib/utils';
import { learningService, type LearningStep, type LearningVideo } from '@/services/learningService';

/** The end card doesn't have to be watched. */
const WATCHED_AT = 0.9;

/** Give it `key={video.id}`. `floating`: the player covers the page, so "Show me" closes it and offers the way back. */
export default function VideoPlayer({ video, startAt = 0, floating = false }: { video: HelpVideo; startAt?: number; floating?: boolean }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { access } = useLearningVideos();
  const queryClient = useQueryClient();
  const player = useRef<HTMLVideoElement>(null);
  // The link changes every hour; keeping the first one stops a refresh from restarting the video.
  const [src] = useState(() => resolveFileUrl(video.video_url));
  const [now, setNow] = useState(startAt);
  const [failed, setFailed] = useState(false);
  const marked = useRef(video.watched);

  // Watched in one language is watched; taking it back takes back every language.
  const changing = (watched: boolean) => (watched ? [video.id] : video.versions.map((v) => v.id));
  const watch = useMutation({
    mutationFn: (watched: boolean) => Promise.all(changing(watched).map((id) => learningService.setWatched(id, watched))),
    onSuccess: (_r, watched) =>
      queryClient.setQueryData<LearningVideo[]>(LEARNING_KEY, (all) => all?.map((v) => (changing(watched).includes(v.id) ? { ...v, watched } : v))),
    onError: (err) => { toast.error(extractApiErrorMessage(err)); },
  });

  const onTime = () => {
    const el = player.current;
    if (!el) return;
    setNow(Math.floor(el.currentTime));
    if (!marked.current && el.duration > 0 && el.currentTime / el.duration >= WATCHED_AT) {
      marked.current = true;
      watch.mutate(true);
    }
  };

  const jump = (at: number) => {
    if (!player.current) return;
    player.current.currentTime = at;
    setNow(at);
    void player.current.play().catch(() => {});
  };

  const here = helpPageFor(pathname);
  const target = (s: LearningStep): HelpPage | undefined => {
    const page = pageOfStep(video, s, here);
    if (!page || access(page) !== 'visible') return undefined;
    // From a form or a record, going to another page would lose what is open.
    return page.path === pathname || isTopLevelPath(pathname) ? page : undefined;
  };
  const show = (s: LearningStep, page: HelpPage) => {
    player.current?.pause();
    if (floating || !window.matchMedia('(min-width: 1024px)').matches) startTour(page.id, s.part, { videoId: video.id, at: s.at });
    else showSpot(page.id, s.part!);
    if (page.path !== pathname) navigate(page.path);
  };

  const current = video.steps.reduce((found, s, i) => (s.at <= now ? i : found), -1);

  /** The same step in the other language: the voice is slower or faster, so the time differs. */
  const speak = (to: LearningVideo) => {
    setVideoLanguage(to.language);
    openHelp(to.id, to.steps.length === video.steps.length ? to.steps[current]?.at ?? 0 : 0);
  };

  return (
    <div className="space-y-4">
      {video.versions.length > 1 && (
        <div role="radiogroup" aria-label="Language of the video" className="inline-flex flex-wrap rounded-lg bg-muted p-0.5">
          {video.versions.map((v) => (
            <button key={v.id} type="button" role="radio" lang={v.language} aria-checked={v.id === video.id} onClick={() => { if (v.id !== video.id) speak(v); }}
              className={cn('h-8 cursor-pointer rounded-md px-3 text-xs font-bold', v.id === video.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
              {LANGUAGE_LABELS[v.language]}
            </button>
          ))}
        </div>
      )}
      {failed ? (
        <p className="rounded-xl bg-muted px-4 py-8 text-center text-sm text-muted-foreground">This video could not be played. Reload the page and try again.</p>
      ) : (
        <video
          ref={player}
          src={src}
          poster={video.thumbnail_url ? resolveFileUrl(video.thumbnail_url) : undefined}
          controls
          autoPlay
          playsInline
          onLoadedMetadata={(e) => { if (startAt) e.currentTarget.currentTime = startAt; }}
          onTimeUpdate={onTime}
          onError={() => setFailed(true)}
          className="max-h-[62dvh] w-full rounded-xl bg-charcoal-strong object-contain"
        />
      )}
      {video.steps.length > 1 && !failed && (
        <div aria-hidden="true" className="flex gap-1">
          {video.steps.map((s, i) => (
            <span key={`${s.at}-${i}`} title={s.title} onClick={() => jump(s.at)} className="-my-1.5 flex-1 cursor-pointer py-1.5">
              <span className={cn('block h-1 rounded-full transition-colors', i <= current ? 'bg-brand' : 'bg-muted-foreground/20')} />
            </span>
          ))}
        </div>
      )}
      <div>
        <h3 className="text-base font-bold text-foreground">{video.title}</h3>
        {video.app !== 'web' && <p className="mt-0.5 text-xs font-medium text-muted-foreground">Shown in the {APP_LABELS[video.app].toLowerCase()}</p>}
        {video.description && <p className="mt-1.5 whitespace-pre-line text-sm text-muted-foreground">{video.description}</p>}
      </div>
      {video.steps.length > 0 && (
        <ol aria-label="Steps in this video">
          {video.steps.map((s, i) => {
            const page = target(s);
            return (
            <li key={`${s.at}-${i}`} className={cn('flex items-center rounded-lg transition-colors hover:bg-muted', i === current && 'bg-brand/10 hover:bg-brand/15')}>
              <button
                type="button"
                onClick={() => jump(s.at)}
                aria-current={i === current ? 'step' : undefined}
                className={cn('flex min-w-0 flex-1 cursor-pointer gap-3 rounded-lg px-2 py-2 text-left text-sm', i === current && 'font-semibold')}
              >
                <span className="w-9 shrink-0 tabular-nums text-muted-foreground">{clock(s.at)}</span>
                <span className="text-foreground">{s.title}</span>
              </button>
              {page && (
                <button
                  type="button"
                  onClick={() => show(s, page)}
                  aria-label={`Show me ${s.part} on ${page.label}`}
                  title={page.path === pathname ? `Show “${s.part}” on this page` : `Go to ${page.label} and show “${s.part}”`}
                  className="mr-1 inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-brand/30 bg-card px-2 text-xs font-bold text-brand transition-colors hover:bg-brand hover:text-white"
                >
                  <Crosshair size={13} /> Show me
                </button>
              )}
            </li>
            );
          })}
        </ol>
      )}
      <Btn
        label={video.watched ? 'Mark as not watched' : 'Mark as watched'}
        icon={video.watched ? <RotateCcw size={14} /> : <Check size={14} />}
        variant="outline"
        size="sm"
        isLoading={watch.isPending}
        onClick={() => { marked.current = true; watch.mutate(!video.watched); }}
      />
    </div>
  );
}
