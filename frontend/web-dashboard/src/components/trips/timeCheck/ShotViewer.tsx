import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, ImagePlus, Loader2, Maximize2, Minimize2, Plus, RotateCw, Trash2, ZoomIn } from 'lucide-react';
import { cn } from '@/lib/utils';
import { resolveFileUrl } from '@/lib/documents';
import type { Row } from './timeCheckModel';

const isVideo = (d: { mime_type?: string | null; file_url: string }) =>
  /^video\//.test(d.mime_type ?? '') || /\.(mp4|mov|webm|3gp)(\?|$)/i.test(d.file_url);

/**
 * The send being checked, big: zoom where you click (move the mouse to pan), rotate, open the
 * original. A send with several screenshots shows them as a strip; ‹ › go to the previous / next send.
 * The office can delete the picture on show (to Recently deleted) and add pictures to the send.
 */
export default function ShotViewer({ row, noun, total, sentLabel, onPrev, onNext, onRemovePicture, onAddPictures }: {
  row: Row;
  noun: string;
  total: number;
  sentLabel: string;
  onPrev?: () => void;
  onNext?: () => void;
  /** Delete one picture of this send; the last one takes the whole send. */
  onRemovePicture?: (docId: string) => Promise<boolean>;
  /** Add pictures to this send. */
  onAddPictures?: (files: File[]) => Promise<void>;
}) {
  const [docIdx, setDocIdx] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [origin, setOrigin] = useState({ x: 50, y: 50 });
  const [turn, setTurn] = useState(0);
  const [tall, setTall] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<null | 'remove' | 'add'>(null);
  const box = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  // A new send starts on its first screenshot, unzoomed.
  useEffect(() => { setDocIdx(0); setZoom(false); setTurn(0); setConfirming(false); }, [row.e.id]);
  // A picture was deleted: stay in range.
  useEffect(() => { setDocIdx((k) => Math.min(k, Math.max(0, row.e.docs.length - 1))); }, [row.e.docs.length]);
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 4000);
    return () => clearTimeout(t);
  }, [confirming]);

  const removeShown = async () => {
    if (!doc || !onRemovePicture || busy) return;
    if (!confirming) { setConfirming(true); return; }
    setBusy('remove');
    try {
      if (await onRemovePicture(doc.id)) setZoom(false);
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  };

  const addPicked = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (picker.current) picker.current.value = '';
    if (!files.length || !onAddPictures) return;
    setBusy('add');
    try {
      await onAddPictures(files);
      setDocIdx(row.e.docs.length);
    } finally {
      setBusy(null);
    }
  };
  const last = row.e.docs.length <= 1;

  const doc = row.e.docs[docIdx] ?? row.e.docs[0];
  const url = doc ? resolveFileUrl(doc.file_url) : '';

  const pan = (ev: React.MouseEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setOrigin({ x: ((ev.clientX - r.left) / r.width) * 100, y: ((ev.clientY - r.top) / r.height) * 100 });
  };

  return (
    <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-sm dark:border-white/10 dark:bg-slate-900">
      <div
        ref={box}
        className={cn(
          'group relative flex h-[55vh] min-h-[320px] flex-1 items-center justify-center overflow-hidden bg-[#1c1b1c] lg:h-auto',
          tall ? 'lg:min-h-[78vh]' : 'lg:min-h-0',
          zoom ? 'cursor-zoom-out' : 'cursor-zoom-in',
        )}
        onClick={(ev) => { if (doc && !isVideo(doc)) { pan(ev); setZoom((z) => !z); } }}
        onMouseMove={(ev) => { if (zoom) pan(ev); }}
      >
        {!doc ? (
          <p className="text-sm text-white/60">No picture in this send.</p>
        ) : isVideo(doc) ? (
          <video src={url} controls className="max-h-full max-w-full" onClick={(e) => e.stopPropagation()} />
        ) : (
          <img
            src={url}
            alt={`${noun} ${row.n}`}
            draggable={false}
            className="max-h-full max-w-full select-none object-contain transition-transform duration-150 ease-out"
            style={{ transform: `rotate(${turn}deg) scale(${zoom ? 2.4 : 1})`, transformOrigin: `${origin.x}% ${origin.y}%` }}
          />
        )}

        {/* Counter + tools */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-3">
          <span className="rounded-full bg-black/55 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur">
            {noun[0].toUpperCase() + noun.slice(1)} {row.n} of {total}
            {row.e.docs.length > 1 && <span className="font-normal text-white/70"> · picture {docIdx + 1}/{row.e.docs.length}</span>}
          </span>
          <div className="pointer-events-auto flex gap-1.5" onClick={(e) => e.stopPropagation()}>
            <ToolBtn label={zoom ? 'Zoom out' : 'Zoom in'} onClick={() => setZoom((z) => !z)}><ZoomIn className="size-4" /></ToolBtn>
            <ToolBtn label="Rotate" onClick={() => setTurn((t) => (t + 90) % 360)}><RotateCw className="size-4" /></ToolBtn>
            <ToolBtn label={tall ? 'Smaller' : 'Taller'} onClick={() => setTall((t) => !t)}>{tall ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}</ToolBtn>
            {onAddPictures && (
              <ToolBtn label={busy === 'add' ? 'Adding…' : `Add a picture to this ${noun}`} onClick={() => picker.current?.click()}>
                {busy === 'add' ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
              </ToolBtn>
            )}
            {doc && onRemovePicture && (
              <button type="button" onClick={() => void removeShown()} disabled={!!busy}
                title={last ? `Delete this ${noun}` : 'Delete this picture'} aria-label={last ? `Delete this ${noun}` : 'Delete this picture'}
                className={cn('flex h-8 items-center justify-center gap-1.5 rounded-lg text-white backdrop-blur transition',
                  confirming ? 'bg-rose-600 px-2.5 text-xs font-semibold hover:bg-rose-700' : 'w-8 bg-black/55 hover:bg-rose-600')}>
                {busy === 'remove' ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                {confirming && (last ? `Delete this ${noun}?` : 'Delete this picture?')}
              </button>
            )}
            {url && (
              <a href={url} target="_blank" rel="noreferrer" title="Open the original" aria-label="Open the original"
                className="flex size-8 items-center justify-center rounded-lg bg-black/55 text-white backdrop-blur transition hover:bg-black/75">
                <ExternalLink className="size-4" />
              </a>
            )}
          </div>
        </div>

        {/* Previous / next send */}
        {onPrev && (
          <button type="button" aria-label="Previous" title="Previous (←)" onClick={(e) => { e.stopPropagation(); onPrev(); }}
            className="absolute left-3 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white opacity-70 backdrop-blur transition hover:bg-black/70 hover:opacity-100">
            <ChevronLeft className="size-5" />
          </button>
        )}
        {onNext && (
          <button type="button" aria-label="Next" title="Next (→)" onClick={(e) => { e.stopPropagation(); onNext(); }}
            className="absolute right-3 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white opacity-70 backdrop-blur transition hover:bg-black/70 hover:opacity-100">
            <ChevronRight className="size-5" />
          </button>
        )}
        {!zoom && doc && !isVideo(doc) && (
          <span className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-2.5 py-1 text-[11px] text-white/80 opacity-0 transition group-hover:opacity-100">
            Click to zoom where you point
          </span>
        )}
      </div>

      <input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => void addPicked(e.target.files)} />
      <div className="flex items-center gap-3 border-t border-black/[0.06] px-3 py-2 dark:border-white/10">
        {(row.e.docs.length > 1 || onAddPictures) && (
          <div className="flex gap-1.5">
            {row.e.docs.map((d, k) => (
              <button key={d.id} type="button" onClick={() => setDocIdx(k)} aria-label={`Picture ${k + 1}`} aria-pressed={k === docIdx}
                className={cn('size-11 overflow-hidden rounded-lg ring-1 ring-black/10 transition dark:ring-white/10', k === docIdx ? 'ring-2 ring-[#FA634E]' : 'opacity-70 hover:opacity-100')}>
                {isVideo(d) ? <span className="flex size-full items-center justify-center bg-slate-800 text-[10px] text-white">Video</span>
                  : <img src={resolveFileUrl(d.file_url)} alt="" className="size-full object-cover" />}
              </button>
            ))}
            {onAddPictures && (
              <button type="button" onClick={() => picker.current?.click()} disabled={!!busy} title={`Add a picture to this ${noun}`} aria-label={`Add a picture to this ${noun}`}
                className="flex size-11 items-center justify-center rounded-lg border border-dashed border-black/20 text-muted-foreground transition hover:bg-muted dark:border-white/20">
                {busy === 'add' ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              </button>
            )}
          </div>
        )}
        <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{sentLabel}</p>
      </div>
    </div>
  );
}

function ToolBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label}
      className="flex size-8 items-center justify-center rounded-lg bg-black/55 text-white backdrop-blur transition hover:bg-black/75">
      {children}
    </button>
  );
}
