import { Check, Play } from 'lucide-react';
import { APP_LABELS, LANGUAGE_LABELS, clock, type HelpVideo } from '@/lib/learning/learning';
import { resolveFileUrl } from '@/lib/documents';

export default function VideoRow({ video, onOpen }: { video: HelpVideo; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="group flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-muted">
      <span className="relative grid h-14 w-20 shrink-0 place-items-center overflow-hidden rounded-lg bg-charcoal text-white">
        {video.thumbnail_url && <img src={resolveFileUrl(video.thumbnail_url)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover object-top opacity-70" />}
        <Play size={18} className="relative fill-current" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-sm font-semibold text-foreground group-hover:text-brand">{video.title}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          {video.duration_seconds > 0 && <span className="tabular-nums">{clock(video.duration_seconds)}</span>}
          {video.app !== 'web' && <span>· {APP_LABELS[video.app]}</span>}
          {video.versions.length > 1 && <span>· {video.versions.map((v) => LANGUAGE_LABELS[v.language]).join(', ')}</span>}
          {video.watched && <span className="inline-flex items-center gap-0.5 font-medium text-emerald-700 dark:text-emerald-400">· <Check size={12} /> Watched</span>}
        </span>
      </span>
    </button>
  );
}
