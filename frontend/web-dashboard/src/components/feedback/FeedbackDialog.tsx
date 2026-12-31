import { useCallback, useEffect, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ImagePlus, Loader2, Pencil, Send, Trash2, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';
import Btn from '@/components/ui/Btn';
import { Dialog, DialogDescription, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { NAV_PAGES, SETTINGS_PAGES, findActiveEntry } from '@/config/navigation';
import { useLayoutMeta } from '@/context/LayoutContext';
import { extractApiErrorMessage } from '@/lib/api';
import {
  FEEDBACK_EVENT, MAX_SHOTS, canvasFromFile, captureScreen, newShot, shotToBlob, type Point, type Shot,
} from '@/lib/feedback/feedback';
import { recentErrors, type RecentError } from '@/lib/feedback/recentErrors';
import { cn } from '@/lib/utils';
import { feedbackService } from '@/services/feedbackService';
import ShotCanvas from './ShotCanvas';

/**
 * "Send feedback", from any page: takes a picture of the screen by itself, the person
 * circles what's wrong if they like, types a few words and sends. Mounted in AppShell and on the full-screen live map;
 * opened with openFeedback() or Alt+F (which also works while another window is open).
 */
export default function FeedbackDialog() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { meta } = useLayoutMeta();
  const [phase, setPhase] = useState<'closed' | 'capturing' | 'open'>('closed');
  const [shots, setShots] = useState<Shot[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  // Kept when the window is closed without sending, so nothing typed is lost.
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [page, setPage] = useState({ path: '', title: '' });
  const [errors, setErrors] = useState<RecentError[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const busy = useRef(false);
  const title = useRef('');
  title.current = meta.title || '';

  const start = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setPage({ path: window.location.pathname + window.location.search, title: title.current || findActiveEntry([...NAV_PAGES, ...SETTINGS_PAGES], window.location.pathname)?.label || '' });
    setErrors(recentErrors());
    setPhase('capturing');
    const picture = await captureScreen();
    const first = picture ? newShot(picture) : null;
    setShots(first ? [first] : []);
    setActiveId(first?.id ?? null);
    setPhase('open');
  }, []);

  const close = () => {
    if (sending) return;
    busy.current = false;
    setPhase('closed');
    setShots([]);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyF') {
        e.preventDefault();
        void start();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener(FEEDBACK_EVENT, start);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener(FEEDBACK_EVENT, start);
    };
  }, [start]);

  const addFiles = useCallback(async (files: File[]) => {
    for (const file of files) {
      try {
        const shot = newShot(await canvasFromFile(file));
        setShots((prev) => (prev.length < MAX_SHOTS ? [...prev, shot] : prev));
        setActiveId(shot.id);
      } catch {
        toast.error('That picture could not be opened. Try a PNG or JPG.');
      }
    }
  }, []);

  useEffect(() => {
    if (phase !== 'open') return;
    const onPaste = (e: ClipboardEvent) => {
      const images = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
      if (images.length === 0) return;
      e.preventDefault();
      void addFiles(images);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [phase, addFiles]);

  const active = shots.find((s) => s.id === activeId) ?? shots[0];
  const setStrokes = (id: string, strokes: Point[][]) => setShots((prev) => prev.map((s) => (s.id === id ? { ...s, strokes } : s)));

  const send = async () => {
    if (sending || !message.trim()) return;
    setSending(true);
    try {
      const item = await feedbackService.send({
        message: message.trim(),
        page_path: page.path,
        page_title: page.title,
        screenshots: await Promise.all(shots.map(shotToBlob)),
        errors,
      });
      qc.invalidateQueries({ queryKey: ['feedback'] });
      toast.success(`Thank you! Feedback #${item.number} sent.`, { action: { label: 'See status', onClick: () => navigate('/feedback') } });
      setMessage('');
      setShots([]);
      busy.current = false;
      setPhase('closed');
    } catch (err) {
      toast.error(`Not sent. ${extractApiErrorMessage(err)}`);
    } finally {
      setSending(false);
    }
  };

  if (phase === 'capturing') {
    return (
      <div data-feedback-ui="" role="status" className="fixed left-1/2 top-4 z-[110] flex -translate-x-1/2 items-center gap-2 rounded-full bg-charcoal px-4 py-2 text-xs font-bold text-white shadow-lg">
        <Loader2 size={14} className="animate-spin" /> Taking a picture of this page…
      </div>
    );
  }

  return (
    <Dialog open={phase === 'open'} onOpenChange={(open) => { if (!open) close(); }}>
      <DialogPortal>
        <DialogOverlay className="z-[100]" />
        <DialogPrimitive.Content
          onOpenAutoFocus={(e) => { e.preventDefault(); textRef.current?.focus(); }}
          // A stray click beside the window must not throw away the marks.
          onInteractOutside={(e) => e.preventDefault()}
          className="fixed left-1/2 top-1/2 z-[101] flex max-h-[95dvh] w-[calc(100%-1.5rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col gap-3 overflow-y-auto rounded-2xl border border-black/[0.06] bg-card p-4 shadow-xl outline-none dark:border-white/10 sm:p-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <DialogTitle className="text-lg font-bold text-foreground">Send feedback</DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">Something wrong, or an idea? A few words are enough.</DialogDescription>
            </div>
            <button type="button" onClick={close} disabled={sending} aria-label="Close" className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <X size={16} />
            </button>
          </div>

          {active && (
            <div className="space-y-2">
              <div className="flex justify-center rounded-xl border border-black/[0.06] bg-muted p-2 dark:border-white/10">
                <ShotCanvas shot={active} disabled={sending} onStrokes={(s) => setStrokes(active.id, s)} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Pencil size={13} className="text-[#DC2626]" /> Drag on the picture to circle the problem
                </p>
                <div className="flex gap-1.5">
                  {active.strokes.length > 0 && (
                    <Btn size="sm" variant="ghost" label="Undo" icon={<Undo2 size={13} />} disabled={sending} onClick={() => setStrokes(active.id, active.strokes.slice(0, -1))} />
                  )}
                  <Btn size="sm" variant="ghost" label="Remove picture" icon={<Trash2 size={13} />} disabled={sending} onClick={() => setShots((prev) => prev.filter((s) => s.id !== active.id))} />
                </div>
              </div>
              {shots.length > 1 && (
                <div className="flex gap-2">
                  {shots.map((s, i) => (
                    <button key={s.id} type="button" onClick={() => setActiveId(s.id)} aria-pressed={s.id === active.id}
                      className={cn('h-8 rounded-lg border px-3 text-xs font-bold transition-colors', s.id === active.id ? 'border-brand text-brand' : 'border-border text-muted-foreground hover:bg-muted')}>
                      Picture {i + 1}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <Textarea
            ref={textRef}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void send(); } }}
            maxLength={4000}
            disabled={sending}
            aria-label="Your feedback"
            placeholder="What happened, or what would you like?"
            className="min-h-20 max-h-40"
          />

          {errors.length > 0 && <p className="text-xs text-muted-foreground">Something failed here a moment ago. The error details are sent along, so you don't have to explain them.</p>}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
            <Btn variant="outline" size="sm" label="Add picture" title="You can also paste one with Ctrl+V" icon={<ImagePlus size={14} />} disabled={sending || shots.length >= MAX_SHOTS} onClick={() => fileRef.current?.click()} />
            <Btn label="Send" title="Ctrl+Enter" icon={<Send size={14} />} isLoading={sending} disabled={!message.trim() || sending} onClick={send} />
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
