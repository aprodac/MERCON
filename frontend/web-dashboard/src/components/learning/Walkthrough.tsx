import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { ArrowLeft, Play, X } from 'lucide-react';
import Btn from '@/components/ui/Btn';
import { cn } from '@/lib/utils';
import { findPart } from '@/lib/learning/findPart';
import { PAGE_GUIDES, type GuidePart } from '@/lib/learning/guides';
import { endTour, markSeen, openHelp, useHelp } from '@/lib/learning/helpStore';
import { clipFor, clock, helpPageFor, videosFor } from '@/lib/learning/learning';
import { useLearningVideos } from '@/lib/learning/useLearningVideos';
import { usePartBox } from '@/lib/learning/usePartBox';
import ClipPlayer from './ClipPlayer';

const CARD_WIDTH = 340;
const CLIP_WIDTH = 480;
const GAP = 14;
const LOAD_WAIT = 4000;

/** Goes round the open page: lights up one button at a time and says what it does. Nothing can be clicked by accident. */
export default function Walkthrough() {
  const { pathname } = useLocation();
  const { tour, tourPart } = useHelp();
  const page = helpPageFor(pathname);
  const here = !!tour && page?.id === tour && page.path === pathname;
  const started = useRef<string | null>(null);

  useEffect(() => {
    if (here) { started.current = tour; return; }
    // Left the page, or never got there (no access).
    if (tour && started.current === tour) { started.current = null; endTour(); return; }
    started.current = null;
    if (!tour) return;
    const t = setTimeout(endTour, 8000);
    return () => clearTimeout(t);
  }, [here, tour]);

  return here ? createPortal(<Tour key={`${tour} ${tourPart}`} pageId={tour} label={page.label} />, document.body) : null;
}

function Tour({ pageId, label }: { pageId: string; label: string }) {
  const guide = PAGE_GUIDES[pageId];
  const { tourPart, tourFrom } = useHelp();
  const { pathname } = useLocation();
  const { videos } = useLearningVideos();
  const [watching, setWatching] = useState(false);
  // Parts the user can see now: some buttons only show with data, or for some people.
  const [parts, setParts] = useState<GuidePart[] | null>(null);
  const [index, setIndex] = useState(-1);
  const card = useRef<HTMLDivElement>(null);
  const [cardHeight, setCardHeight] = useState(180);

  useEffect(() => {
    const all = guide?.parts ?? [];
    const until = Date.now() + LOAD_WAIT;
    const look = () => {
      const found = all.filter((p) => findPart(p.find));
      const enough = tourPart ? found.some((p) => p.find === tourPart) : found.length === all.length;
      if (!enough && Date.now() < until) return;
      setParts(found);
      if (tourPart) setIndex(found.findIndex((p) => p.find === tourPart));
      clearInterval(timer);
    };
    const timer = setInterval(look, 200);
    return () => clearInterval(timer);
  }, [guide, tourPart]);

  const total = parts?.length ?? 0;
  const done = index >= total;
  const part = parts?.[index];
  const box = usePartBox(part?.find);
  const own = videosFor(helpPageFor(pathname), videos).own;
  const pageVideo = own.find((v) => !v.watched) ?? own[0];
  // The start plays the page's whole video, each stop its own part of it.
  const clip = part ? clipFor(pageId, part.find, videos) : index < 0 && parts && pageVideo ? { video: pageVideo, from: 0, to: Infinity } : undefined;

  useEffect(() => setWatching(false), [index]);

  // Someone who came to see one button has not been round the page.
  const finish = useCallback(() => { if (!tourPart) markSeen(pageId); endTour(); }, [pageId, tourPart]);
  const next = useCallback(() => { if (parts) { if (index >= total) finish(); else setIndex(index + 1); } }, [parts, index, total, finish]);
  const back = useCallback(() => setIndex((i) => Math.max(-1, i - 1)), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') endTour();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') back();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [next, back]);

  useEffect(() => {
    card.current?.focus();
    if (card.current) setCardHeight(card.current.offsetHeight);
  }, [index, box, parts, watching]);

  const width = Math.min(watching ? CLIP_WIDTH : CARD_WIDTH, window.innerWidth - 24);
  const clamp = (n: number, max: number) => Math.max(12, Math.min(n, max));
  let place = { left: (window.innerWidth - width) / 2, top: (window.innerHeight - cardHeight) / 2 };
  if (box) {
    const below = box.top + box.height + GAP;
    const above = box.top - GAP - cardHeight;
    const maxTop = window.innerHeight - cardHeight - 12;
    const left = clamp(box.left + box.width / 2 - width / 2, window.innerWidth - width - 12);
    if (below <= maxTop) place = { left, top: below };
    else if (above >= 12) place = { left, top: above };
    // A tall part: beside it, or over its lower end when there is no room.
    else place = { left: box.left + box.width + GAP + width < window.innerWidth ? box.left + box.width + GAP : clamp(box.left - GAP - width, window.innerWidth - width - 12), top: maxTop };
  }

  return (
    <div data-tour className="fixed inset-0 z-[100000]">
      {box ? (
        <div className="pointer-events-none absolute rounded-xl ring-[3px] ring-brand transition-all duration-200" style={{ ...box, boxShadow: '0 0 0 9999px rgba(62,60,61,.7)' }} />
      ) : (
        <div className="absolute inset-0 bg-charcoal/70" />
      )}
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-label={`Walkthrough: ${label}`}
        tabIndex={-1}
        style={{ ...place, width }}
        className="absolute rounded-2xl border border-black/[0.06] bg-card p-4 shadow-2xl outline-none dark:border-white/10"
      >
        {total > 0 && (
          <div aria-hidden="true" className="mb-3 flex gap-1">
            {parts!.map((p, i) => <span key={p.find} className={cn('h-1 flex-1 rounded-full transition-colors', i <= index ? 'bg-brand' : 'bg-muted-foreground/20')} />)}
          </div>
        )}
        <div className="mb-1.5 flex items-start justify-between gap-2">
          <h2 className="text-base font-bold text-foreground">{index < 0 ? label : done ? 'That’s this page' : part?.find.replace(/[(,]\s*$/, '').trim()}</h2>
          <button type="button" onClick={endTour} aria-label="Stop the walkthrough" className="-mr-1 -mt-1 grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"><X size={16} /></button>
        </div>
        <p aria-live="polite" className="text-sm leading-relaxed text-muted-foreground">
          {index < 0 ? guide?.about : done ? 'Click Help at the top of any page for its steps, videos and word list.' : part?.text}
        </p>
        {clip && (watching ? (
          <div className="mt-3"><ClipPlayer key={part?.find ?? clip.video.id} clip={clip} /></div>
        ) : (
          <button type="button" onClick={() => setWatching(true)} className="mt-3 flex w-full cursor-pointer items-center gap-2.5 rounded-xl bg-brand/10 px-3 py-2 text-left text-sm font-bold text-brand transition-colors hover:bg-brand/15">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand text-white"><Play size={12} fill="currentColor" /></span>
            {part ? 'Watch this part' : `Watch the video${clip.video.duration_seconds ? ` (${clock(clip.video.duration_seconds)})` : ''}`}
          </button>
        ))}
        {tourFrom && (
          <button type="button" onClick={() => { endTour(); openHelp(tourFrom.videoId, tourFrom.at); }} className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg text-sm font-semibold text-brand hover:underline">
            <ArrowLeft size={14} /> Back to the video
          </button>
        )}
        <div className="mt-4 flex items-center gap-2">
          <span className="flex-1 text-xs text-muted-foreground">{index >= 0 && !done ? `${index + 1} of ${total}` : ''}</span>
          {index >= 0 && !done && <Btn label="Back" variant="ghost" size="sm" onClick={back} />}
          {done && <Btn label="See the steps" variant="outline" size="sm" onClick={() => { finish(); openHelp(); }} />}
          <Btn label={index < 0 ? 'Start' : done ? 'Done' : 'Next'} size="sm" isLoading={!parts} onClick={next} />
        </div>
      </div>
    </div>
  );
}
