import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Check, Eye, ImageOff, MessageSquarePlus, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Btn from '@/components/ui/Btn';
import StatusBadge from '@/components/ui/StatusBadge';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { usePermissions } from '@/hooks/usePermissions';
import { extractApiErrorMessage } from '@/lib/api';
import { resolveFileUrl } from '@/lib/documents';
import { openFeedback } from '@/lib/feedback/feedback';
import { feedbackService, type FeedbackItem, type FeedbackStatus } from '@/services/feedbackService';

type Filter = 'All' | FeedbackStatus;
const FILTERS: Filter[] = ['All', 'Open', 'Acknowledged', 'Fixed'];
const PER_PAGE = 20;

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Who moved it on and when, in words both sides understand. */
function progress(f: FeedbackItem): string {
  if (f.status === 'Fixed' && f.fixed_at) return `Fixed by ${f.status_by ?? 'the team'}, ${when(f.fixed_at)}`;
  if (f.status === 'Acknowledged' && f.acknowledged_at) return `Seen by ${f.status_by ?? 'the team'}, ${when(f.acknowledged_at)}. Being worked on.`;
  return 'Waiting to be seen';
}

/** Everything the office sent, for both sides: the office follows it here, superadmins move it on. */
export default function FeedbackPage() {
  const { isSuperAdmin } = usePermissions();
  const [filter, setFilter] = useState<Filter>('All');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ['feedback', filter, page],
    queryFn: () => feedbackService.list({ page, per_page: PER_PAGE, status: filter === 'All' ? undefined : filter }),
    placeholderData: keepPreviousData,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });
  const items = q.data?.data.items ?? [];
  const counts = q.data?.data.counts;
  const totalPages = q.data?.meta?.total_pages ?? 1;
  const count = (f: Filter) => (!counts ? '' : f === 'All' ? counts.Open + counts.Acknowledged + counts.Fixed : counts[f]);

  return (
    <DashboardLayout active="Feedback" title="Feedback">
      <div className="mx-auto w-full max-w-[1040px] space-y-4 px-4 pb-10 pt-5 animate-fade-in sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs value={filter} onValueChange={(v) => { setFilter(v as Filter); setPage(1); }}>
            <TabsList>
              {FILTERS.map((f) => (
                <TabsTrigger key={f} value={f} className="gap-1.5 px-2 sm:px-3">{f} <span className="tabular-nums opacity-60">{count(f)}</span></TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <Btn label="Send feedback" icon={<MessageSquarePlus size={14} />} onClick={openFeedback} />
        </div>

        {q.isLoading ? (
          <div className="h-40 animate-pulse rounded-2xl bg-card" />
        ) : q.isError ? (
          <div className="rounded-2xl border border-black/[0.06] bg-card px-5 py-10 text-center dark:border-white/10">
            <p className="mb-3 text-sm text-muted-foreground">Feedback could not be loaded.</p>
            <Btn label="Try again" variant="outline" size="sm" onClick={() => q.refetch()} />
          </div>
        ) : items.length === 0 ? (
          <p className="rounded-2xl border border-black/[0.06] bg-card px-5 py-10 text-center text-sm text-muted-foreground dark:border-white/10">
            {filter === 'All' ? 'No feedback yet. Press “Feedback” at the top of any page to send some.' : `Nothing is ${filter.toLowerCase()} right now.`}
          </p>
        ) : (
          <ul className="divide-y divide-black/[0.05] overflow-hidden rounded-2xl border border-black/[0.06] bg-card shadow-sm dark:divide-white/10 dark:border-white/10">
            {items.map((f) => (
              <li key={f.id}>
                <button type="button" onClick={() => setOpenId(f.id)} className="flex w-full cursor-pointer items-start gap-4 px-4 py-3.5 text-left transition-colors hover:bg-muted/50">
                  <span className="hidden h-16 w-24 shrink-0 place-items-center overflow-hidden rounded-lg border border-black/[0.06] bg-muted dark:border-white/10 sm:grid">
                    {f.screenshots[0]
                      ? <img src={resolveFileUrl(f.screenshots[0])} alt="" loading="lazy" className="h-full w-full object-cover object-top" />
                      : <ImageOff size={16} className="text-muted-foreground" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="mb-0.5 flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold tabular-nums text-muted-foreground">#{f.number}</span>
                      <StatusBadge status={f.status} />
                    </span>
                    <span className="line-clamp-2 whitespace-pre-line break-words text-sm font-semibold text-foreground">{f.message}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {f.created_by}, {when(f.createdAt)}{f.page_title ? ` · ${f.page_title}` : ''}
                    </span>
                    {f.reply && <span className="mt-1 line-clamp-1 text-xs text-foreground/80">Answer: {f.reply}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-3 text-xs text-muted-foreground">
            <Btn label="Newer" variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} />
            Page {page} of {totalPages}
            <Btn label="Older" variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} />
          </div>
        )}
      </div>
      <FeedbackDetail item={items.find((f) => f.id === openId) ?? null} canManage={isSuperAdmin} onClose={() => setOpenId(null)} />
    </DashboardLayout>
  );
}

function FeedbackDetail({ item, canManage, onClose }: { item: FeedbackItem | null; canManage: boolean; onClose: () => void }) {
  return (
    <Dialog open={!!item} onOpenChange={(o) => { if (!o) onClose(); }}>
      {item && (
        <DialogContent className="max-w-3xl overflow-y-auto">
          <div className="space-y-1 pr-8">
            <DialogTitle className="flex items-center gap-2 text-lg font-bold">Feedback #{item.number} <StatusBadge status={item.status} /></DialogTitle>
            <DialogDescription>{item.created_by}, {when(item.createdAt)}. {progress(item)}</DialogDescription>
          </div>
          <p className="whitespace-pre-line break-words text-sm text-foreground">{item.message}</p>
          {item.screenshots.map((s, i) => (
            <a key={i} href={resolveFileUrl(s)} target="_blank" rel="noreferrer" title="Open full size">
              <img src={resolveFileUrl(s)} alt={`Picture ${i + 1}`} className="max-h-[50dvh] w-full rounded-xl border border-black/[0.06] bg-muted object-contain dark:border-white/10" />
            </a>
          ))}
          <p className="text-xs text-muted-foreground">
            {item.page_path && <>Sent from <Link to={item.page_path} className="font-semibold text-brand hover:underline">{item.page_title || item.page_path}</Link></>}
            {canManage && item.screen_size && ` · ${item.screen_size}`}
            {canManage && item.browser && <span className="block break-words">{item.browser}</span>}
          </p>
          {canManage
            ? <ManageFeedback key={item.id} item={item} />
            : item.reply && (
              <div className="rounded-xl bg-muted px-4 py-3">
                <p className="text-xs font-bold text-muted-foreground">Answer</p>
                <p className="whitespace-pre-line break-words text-sm text-foreground">{item.reply}</p>
              </div>
            )}
        </DialogContent>
      )}
    </Dialog>
  );
}

function ManageFeedback({ item }: { item: FeedbackItem }) {
  const qc = useQueryClient();
  const [reply, setReply] = useState(item.reply ?? '');
  const changed = reply.trim() !== (item.reply ?? '');
  const save = useMutation({
    // An answer being typed goes along with whichever button is pressed.
    mutationFn: (status?: FeedbackStatus) => feedbackService.update(item.id, { status, ...(changed ? { reply: reply.trim() } : {}) }),
    onSuccess: (f) => {
      qc.invalidateQueries({ queryKey: ['feedback'] });
      toast.success(f.status === item.status ? 'Answer saved' : `#${f.number} is now ${f.status.toLowerCase()}`);
    },
    onError: (err) => toast.error(extractApiErrorMessage(err)),
  });

  return (
    <div className="space-y-3 border-t border-black/[0.06] pt-4 dark:border-white/10">
      <Textarea value={reply} onChange={(e) => setReply(e.target.value)} maxLength={2000} aria-label="Answer" placeholder="Answer for the team (optional)" />
      <div className="flex flex-wrap justify-end gap-2">
        {changed && <Btn label="Save answer" variant="ghost" disabled={save.isPending} onClick={() => save.mutate(undefined)} />}
        {item.status !== 'Open' && <Btn label="Open again" variant="outline" icon={<RotateCcw size={14} />} disabled={save.isPending} onClick={() => save.mutate('Open')} />}
        {item.status === 'Open' && <Btn label="Acknowledge" variant="outline" icon={<Eye size={14} />} disabled={save.isPending} onClick={() => save.mutate('Acknowledged')} />}
        {item.status !== 'Fixed' && <Btn label="Mark fixed" icon={<Check size={14} />} disabled={save.isPending} onClick={() => save.mutate('Fixed')} />}
      </div>
    </div>
  );
}
