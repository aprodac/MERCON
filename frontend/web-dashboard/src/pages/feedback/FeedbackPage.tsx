import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { ImageOff, MessageCircle, MessageSquarePlus } from 'lucide-react';
import FeedbackDetail from '@/components/feedback/FeedbackDetail';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Btn from '@/components/ui/Btn';
import StatusBadge from '@/components/ui/StatusBadge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { usePermissions } from '@/hooks/usePermissions';
import { resolveFileUrl } from '@/lib/documents';
import { openFeedback } from '@/lib/feedback/feedback';
import { feedbackWhen, waitsForSender } from '@/lib/feedback/status';
import { feedbackService, type FeedbackStatus } from '@/services/feedbackService';
import { authStore } from '@/store/authStore';

type Filter = 'All' | FeedbackStatus;
const FILTERS: Filter[] = ['All', 'Open', 'Acknowledged', 'Fixed'];
const PER_PAGE = 20;

/** Everything the office sent, for both sides: the office follows it here, superadmins move it on. */
export default function FeedbackPage() {
  const { isSuperAdmin } = usePermissions();
  const [filter, setFilter] = useState<Filter>('All');
  const [page, setPage] = useState(1);
  const userId = authStore.getUser()?.id;
  // In the address, so a notification opens the feedback it is about.
  const [params, setParams] = useSearchParams();
  const openId = params.get('open');
  const setOpenId = (id: string | null) => setParams((p) => { if (id) p.set('open', id); else p.delete('open'); return p; }, { replace: true });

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
                      {f.needs_me && <span className="size-2 shrink-0 rounded-full bg-brand" role="img" aria-label="Needs you" title="New, or waiting for you" />}
                      <span className="text-xs font-bold tabular-nums text-muted-foreground">#{f.number}</span>
                      <StatusBadge status={f.status} />
                      {f.confirmed_at && <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{f.created_by_id === userId ? 'You' : f.created_by} confirmed it works</span>}
                      {isSuperAdmin && !!f.errors?.length && <span className="text-xs font-semibold text-[#DC2626]">{f.errors.length} {f.errors.length === 1 ? 'error' : 'errors'} attached</span>}
                    </span>
                    <span className="line-clamp-2 whitespace-pre-line break-words text-sm font-semibold text-foreground">{f.message}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {f.created_by}, {feedbackWhen(f.createdAt)}{f.page_title ? ` · ${f.page_title}` : ''}
                    </span>
                    {waitsForSender(f) && f.created_by_id === userId && <span className="mt-1 block text-xs font-bold text-emerald-700 dark:text-emerald-400">Does it work now? Open to answer.</span>}
                    {f.last_message && (
                      <span className="mt-1 flex items-center gap-1.5 text-xs text-foreground/80">
                        <MessageCircle size={13} className="shrink-0 text-muted-foreground" aria-hidden />
                        <span className="tabular-nums" title="Replies">{f.message_count}</span>
                        <span className="truncate">{f.last_message.created_by_id === userId ? 'You' : f.last_message.created_by}: {f.last_message.message}</span>
                      </span>
                    )}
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
      <FeedbackDetail id={openId} preview={items.find((f) => f.id === openId)} canManage={isSuperAdmin} userId={userId} onClose={() => setOpenId(null)} />
    </DashboardLayout>
  );
}
