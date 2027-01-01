import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Check, ChevronRight, Eye, ImagePlus, RotateCcw, Send, ThumbsUp, X } from 'lucide-react';
import { toast } from 'sonner';
import Btn from '@/components/ui/Btn';
import StatusBadge from '@/components/ui/StatusBadge';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { extractApiErrorMessage } from '@/lib/api';
import { resolveFileUrl } from '@/lib/documents';
import { MAX_SHOTS, canvasFromFile, newShot, shotToBlob, type Shot } from '@/lib/feedback/feedback';
import { feedbackWhen, senderCannotReply, waitsForSender } from '@/lib/feedback/status';
import { cn } from '@/lib/utils';
import { feedbackService, type FeedbackEvent, type FeedbackItem, type FeedbackMessage } from '@/services/feedbackService';
import { companyShort } from '@/lib/company';

const STEP: Record<FeedbackEvent, string> = {
  Open: 'opened this again',
  Acknowledged: 'has seen this and is working on it',
  Fixed: 'marked this as fixed',
  Confirmed: 'says it works now',
  Reopened: 'says it is still a problem',
};

interface Draft { text: string; shots: Shot[] }

interface Props {
  id: string | null;
  /** The row from the list, shown while the conversation loads. */
  preview?: FeedbackItem;
  canManage: boolean;
  userId?: string;
  onClose: () => void;
}

/** One feedback: what was sent, the conversation under it, and the next step for whoever is looking. */
export default function FeedbackDetail({ id, preview, canManage, userId, onClose }: Props) {
  // Kept per feedback while the page is open, so closing the window loses nothing typed or attached.
  const drafts = useRef(new Map<string, Draft>());
  const q = useQuery({
    queryKey: ['feedback', 'item', id],
    queryFn: () => feedbackService.get(id!),
    enabled: !!id,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 10_000,
  });
  const item = q.data ?? preview;
  const messageCount = q.data?.messages.length ?? 0;
  const qc = useQueryClient();
  // Reading it cleared its notifications on the server: refresh the numbers and the bell.
  useEffect(() => {
    if (!q.data) return;
    qc.invalidateQueries({ queryKey: ['feedback', 'count'] });
    qc.invalidateQueries({ queryKey: ['notifications'] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data?.id, messageCount, qc]);
  const endRef = useRef<HTMLDivElement>(null);
  // Straight to the newest reply, on opening and when one arrives.
  useEffect(() => { if (messageCount) endRef.current?.scrollIntoView({ block: 'end' }); }, [id, messageCount]);

  return (
    <Dialog open={!!id} onOpenChange={(o) => { if (!o) onClose(); }}>
      {id && (
        // Above the floating assistant (z-60), which would cover the Reply button on phones.
        <DialogContent className="z-[70] flex max-w-3xl flex-col gap-0 overflow-hidden p-0 sm:p-0">
          {!item ? (
            <div className="p-4 sm:p-6">
              <DialogTitle className="pr-8 text-lg font-bold">Feedback</DialogTitle>
              <DialogDescription>{q.isError ? extractApiErrorMessage(q.error) : 'Loading…'}</DialogDescription>
            </div>
          ) : (
            <>
              <div className="shrink-0 space-y-1 border-b border-black/[0.06] py-3 pl-4 pr-12 dark:border-white/10 sm:py-4 sm:pl-6">
                <DialogTitle className="flex items-center gap-2 text-lg font-bold">Feedback #{item.number} <StatusBadge status={item.status} /></DialogTitle>
                <DialogDescription>
                  {item.created_by}, {feedbackWhen(item.createdAt)}
                  {item.page_path && <> · from <Link to={item.page_path} className="font-semibold text-brand hover:underline">{item.page_title || item.page_path}</Link></>}
                  {!item.page_path && item.page_title && ` · ${item.page_title}`}
                </DialogDescription>
              </div>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
                <p className="whitespace-pre-line break-words text-sm text-foreground">{item.message}</p>
                <Pictures urls={item.screenshots} size={messageCount ? 'medium' : 'large'} />
                {canManage && <TechnicalDetails item={item} />}
                {senderCannotReply(item) && <p className="text-xs text-muted-foreground">Sent from TestFlight by someone without a {companyShort()} login, so they don’t see replies here.</p>}

                {!!q.data?.messages.length && (
                  <ul className="space-y-3 border-t border-black/[0.06] pt-4 dark:border-white/10">
                    {q.data.messages.map((m) => <Message key={m.id} m={m} mine={m.created_by_id === userId} />)}
                  </ul>
                )}
                {!q.data && q.isError && <p className="text-sm text-muted-foreground">The replies could not be loaded. {extractApiErrorMessage(q.error)}</p>}
                <div ref={endRef} />
              </div>
              <Composer key={item.id} item={item} canManage={canManage} isSender={!!userId && item.created_by_id === userId} drafts={drafts.current} />
            </>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

function Pictures({ urls, size = 'small' }: { urls: string[]; size?: 'small' | 'medium' | 'large' }) {
  if (urls.length === 0) return null;
  return (
    <div className={size === 'small' ? 'mt-2 flex flex-wrap gap-2' : 'space-y-3'}>
      {urls.map((u, i) => (
        <a key={i} href={resolveFileUrl(u)} target="_blank" rel="noreferrer" title="Open full size" className="block">
          <img src={resolveFileUrl(u)} alt={`Picture ${i + 1}`}
            className={cn('rounded-xl border border-black/[0.06] bg-muted object-contain dark:border-white/10', { small: 'h-32 max-w-full', medium: 'h-56 w-full', large: 'max-h-[45dvh] w-full' }[size])} />
        </a>
      ))}
    </div>
  );
}

function Message({ m, mine }: { m: FeedbackMessage; mine: boolean }) {
  const hasBody = !!m.message || m.screenshots.length > 0;
  return (
    <li className={cn('flex flex-col', mine ? 'items-end' : 'items-start')}>
      <p className="text-xs text-muted-foreground">
        <span className="font-bold text-foreground">{mine ? 'You' : m.created_by}</span>
        {m.event && ` ${mine ? STEP[m.event].replace(/^has /, 'have ').replace(/^says /, 'said ').replace(' is working', ' are working') : STEP[m.event]}`}, {feedbackWhen(m.createdAt)}
      </p>
      {hasBody && (
        <div className={cn('mt-1 max-w-[85%] rounded-2xl px-4 py-2.5', m.from_team ? 'bg-brand/10' : 'bg-muted')}>
          {m.message && <p className="whitespace-pre-line break-words text-sm text-foreground">{m.message}</p>}
          <Pictures urls={m.screenshots} />
        </div>
      )}
    </li>
  );
}

/** For Linaul only: the browser, and what failed on the sender's screen just before. */
function TechnicalDetails({ item }: { item: FeedbackItem }) {
  const errors = item.errors ?? [];
  return (
    <details open={errors.length > 0} className="group rounded-xl border border-black/[0.06] px-4 py-2.5 text-xs dark:border-white/10">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-bold text-foreground">
        <ChevronRight size={14} className="transition-transform group-open:rotate-90" />
        {errors.length ? `${errors.length} ${errors.length === 1 ? 'error' : 'errors'} just before this was sent` : 'Technical details'}
      </summary>
      <div className="mt-2 space-y-2 text-muted-foreground">
        {errors.map((e, i) => (
          <div key={i} className="break-words">
            <p className="font-semibold text-[#DC2626]">{e.status ? `${e.status} · ` : ''}{e.message}</p>
            <p>{e.request && <span className="font-mono">{e.request}</span>}{e.request && ' · '}on {e.route}, {feedbackWhen(e.at)}{e.ref && ` · Ref: ${e.ref}`}</p>
          </div>
        ))}
        <p className="break-words">{[item.screen_size, item.browser].filter(Boolean).join(' · ')}</p>
      </div>
    </details>
  );
}

function Composer({ item, canManage, isSender, drafts }: { item: FeedbackItem; canManage: boolean; isSender: boolean; drafts: Map<string, Draft> }) {
  const qc = useQueryClient();
  const [text, setText] = useState(drafts.get(item.id)?.text ?? '');
  const [shots, setShots] = useState<Shot[]>(drafts.get(item.id)?.shots ?? []);
  const fileRef = useRef<HTMLInputElement>(null);
  const asks = isSender && waitsForSender(item);
  useEffect(() => { drafts.set(item.id, { text, shots }); }, [drafts, item.id, text, shots]);

  const addFiles = useCallback(async (files: File[]) => {
    for (const file of files) {
      try {
        const shot = newShot(await canvasFromFile(file));
        setShots((prev) => (prev.length < MAX_SHOTS ? [...prev, shot] : prev));
      } catch {
        toast.error('That picture could not be opened. Try a PNG or JPG.');
      }
    }
  }, []);

  const save = useMutation({
    // Whatever is typed goes along with whichever button is pressed.
    mutationFn: async (event?: FeedbackEvent) =>
      feedbackService.reply(item.id, { message: text.trim(), event, screenshots: await Promise.all(shots.map(shotToBlob)) }),
    onSuccess: (f, event) => {
      qc.setQueryData(['feedback', 'item', item.id], f);
      qc.invalidateQueries({ queryKey: ['feedback'] });
      setText('');
      setShots([]);
      toast.success(event === 'Confirmed' ? 'Thank you! Good to know it works.' : event === 'Reopened' ? 'Thanks, it is open again.' : event ? `#${f.number} is now ${f.status.toLowerCase()}` : 'Reply sent');
    },
    onError: (err) => {
      toast.error(extractApiErrorMessage(err));
      qc.invalidateQueries({ queryKey: ['feedback'] });
    },
  });
  const busy = save.isPending;
  const canSend = !busy && (!!text.trim() || shots.length > 0);

  return (
    <div className="shrink-0 space-y-3 border-t border-black/[0.06] bg-background px-4 py-3 dark:border-white/10 sm:px-6 sm:py-4">
      {asks && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-500/10 px-4 py-3">
          <p className="text-sm font-bold text-foreground">This is marked as fixed. Does it work now?</p>
          <div className="flex flex-wrap gap-2">
            <Btn size="sm" variant="outline" label="Still a problem" icon={<RotateCcw size={14} />} disabled={busy} onClick={() => save.mutate('Reopened')} />
            <Btn size="sm" variant="success" label="Yes, works" icon={<ThumbsUp size={14} />} disabled={busy} onClick={() => save.mutate('Confirmed')} />
          </div>
        </div>
      )}
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && canSend) { e.preventDefault(); save.mutate(undefined); } }}
        onPaste={(e) => {
          const images = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'));
          if (images.length) { e.preventDefault(); void addFiles(images); }
        }}
        maxLength={4000}
        disabled={busy}
        aria-label="Reply"
        placeholder={asks ? 'Still a problem? Say what happens (optional)' : 'Write a reply'}
        className="min-h-16 max-h-40"
      />
      {shots.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {shots.map((s, i) => (
            <span key={s.id} className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs font-bold text-muted-foreground">
              Picture {i + 1}
              <button type="button" aria-label={`Remove picture ${i + 1}`} disabled={busy} onClick={() => setShots((prev) => prev.filter((x) => x.id !== s.id))} className="rounded hover:text-foreground"><X size={13} /></button>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        <Btn variant="ghost" size="sm" label="Add picture" title="You can also paste one with Ctrl+V" icon={<ImagePlus size={14} />} disabled={busy || shots.length >= MAX_SHOTS} onClick={() => fileRef.current?.click()} />
        <div className="flex flex-wrap justify-end gap-2">
          {canManage && item.status !== 'Open' && <Btn size="sm" label="Open again" variant="outline" icon={<RotateCcw size={14} />} disabled={busy} onClick={() => save.mutate('Open')} />}
          {canManage && item.status === 'Open' && <Btn size="sm" label="Acknowledge" variant="outline" icon={<Eye size={14} />} disabled={busy} onClick={() => save.mutate('Acknowledged')} />}
          {canManage && item.status !== 'Fixed' && <Btn size="sm" label="Mark fixed" variant="outline" icon={<Check size={14} />} disabled={busy} onClick={() => save.mutate('Fixed')} />}
          <Btn size="sm" label="Reply" title="Ctrl+Enter" icon={<Send size={14} />} isLoading={busy} disabled={!canSend} onClick={() => save.mutate(undefined)} />
        </div>
      </div>
    </div>
  );
}
