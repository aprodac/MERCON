import { useEffect, useRef } from 'react';
import { paintShot, type Point, type Shot } from '@/lib/feedback/feedback';

/** The picture; drag on it to circle something in red. */
export default function ShotCanvas({ shot, onStrokes, disabled }: { shot: Shot; onStrokes: (strokes: Point[][]) => void; disabled?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  useEffect(() => { if (ref.current) paintShot(ref.current, shot); }, [shot]);

  const at = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - box.left) / box.width) * e.currentTarget.width,
      y: ((e.clientY - box.top) / box.height) * e.currentTarget.height,
    };
  };

  return (
    <canvas
      ref={ref}
      role="img"
      aria-label="Picture of your screen. Drag on it to mark something."
      className="block max-h-[44dvh] max-w-full touch-none cursor-crosshair rounded-lg"
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drawing.current = true;
        onStrokes([...shot.strokes, [at(e)]]);
      }}
      onPointerMove={(e) => {
        if (!drawing.current) return;
        const last = shot.strokes[shot.strokes.length - 1] ?? [];
        onStrokes([...shot.strokes.slice(0, -1), [...last, at(e)]]);
      }}
      onPointerUp={() => { drawing.current = false; }}
      onPointerCancel={() => { drawing.current = false; }}
    />
  );
}
