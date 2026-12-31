import { useRef, useState } from 'react';
import { resolveFileUrl } from '@/lib/documents';
import type { Clip } from '@/lib/learning/learning';

/** Plays one piece of a video and stops. Pressing play again goes on with the rest. */
export default function ClipPlayer({ clip }: { clip: Clip }) {
  const [src] = useState(() => resolveFileUrl(clip.video.video_url));
  const [failed, setFailed] = useState(false);
  const stopped = useRef(false);
  if (failed) return <p className="rounded-xl bg-muted px-4 py-6 text-center text-sm text-muted-foreground">This video could not be played.</p>;
  return (
    <video
      src={src}
      controls
      autoPlay
      playsInline
      aria-label={clip.video.title}
      onLoadedMetadata={(e) => { e.currentTarget.currentTime = clip.from; }}
      onTimeUpdate={(e) => {
        // Once: whoever plays on past the end wants to see the rest.
        if (stopped.current || e.currentTarget.currentTime < clip.to) return;
        stopped.current = true;
        e.currentTarget.pause();
      }}
      onError={() => setFailed(true)}
      className="aspect-video w-full rounded-xl bg-charcoal-strong object-contain"
    />
  );
}
