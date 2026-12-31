import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import Btn from '@/components/ui/Btn';
import { extractApiErrorMessage } from '@/lib/api';
import { resolveFileUrl } from '@/lib/documents';
import { APP_LABELS, clock } from '@/lib/learning/learning';
import { LEARNING_KEY } from '@/lib/learning/useLearningVideos';
import { cn } from '@/lib/utils';
import { learningService, type LearningVideo } from '@/services/learningService';

/** The end card doesn't have to be watched. */
const WATCHED_AT = 0.9;

/** Give it `key={video.id}`. */
export default function VideoPlayer({ video }: { video: LearningVideo }) {
  const queryClient = useQueryClient();
  const player = useRef<HTMLVideoElement>(null);
  // The link changes every hour; keeping the first one stops a refresh from restarting the video.
  const [src] = useState(() => resolveFileUrl(video.video_url));
  const [now, setNow] = useState(0);
  const [failed, setFailed] = useState(false);
  const marked = useRef(video.watched);

  const watch = useMutation({
    mutationFn: (watched: boolean) => learningService.setWatched(video.id, watched),
    onSuccess: (_r, watched) =>
      queryClient.setQueryData<LearningVideo[]>(LEARNING_KEY, (all) => all?.map((v) => (v.id === video.id ? { ...v, watched } : v))),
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

  const current = video.steps.reduce((found, s, i) => (s.at <= now ? i : found), -1);

  return (
    <div className="space-y-4">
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
          onTimeUpdate={onTime}
          onError={() => setFailed(true)}
          className="max-h-[62dvh] w-full rounded-xl bg-charcoal-strong object-contain"
        />
      )}
      <div>
        <h3 className="text-base font-bold text-foreground">{video.title}</h3>
        {video.app !== 'web' && <p className="mt-0.5 text-xs font-medium text-muted-foreground">Shown in the {APP_LABELS[video.app].toLowerCase()}</p>}
        {video.description && <p className="mt-1.5 whitespace-pre-line text-sm text-muted-foreground">{video.description}</p>}
      </div>
      {video.steps.length > 0 && (
        <ol aria-label="Steps in this video">
          {video.steps.map((s, i) => (
            <li key={`${s.at}-${i}`}>
              <button
                type="button"
                onClick={() => jump(s.at)}
                aria-current={i === current ? 'step' : undefined}
                className={cn('flex w-full cursor-pointer gap-3 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted', i === current && 'bg-brand/10 font-semibold')}
              >
                <span className="w-9 shrink-0 tabular-nums text-muted-foreground">{clock(s.at)}</span>
                <span className="text-foreground">{s.title}</span>
              </button>
            </li>
          ))}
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
