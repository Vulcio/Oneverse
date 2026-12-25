import { deckVideoTime, type MediaItem } from "@oneverse/core";
import { AudioLines, Film, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { cn } from "@oneverse/ui/lib/utils";

const NO_PICTURE: Record<"video" | "youtube" | "sound", LucideIcon> = { video: Film, youtube: Film, sound: AudioLines };

/** Something of Media, small (issue #910): its picture, a video's first one, a sound's shape; how long it lasts. */
export function MediaThumb({ item, plain = false, className }: { item: MediaItem; /** Without saying what it is and how long it lasts: among others, on a collection. */ plain?: boolean; className?: string }) {
  /** The one that couldn't be read: YouTube's, offline or blocked. */
  const [broken, setBroken] = useState<string | null>(null);
  // Until the server made the small one, a photo is shown itself.
  const picture = item.preview ?? (item.kind === "picture" ? item.url : null);
  const Icon = item.kind === "picture" ? null : NO_PICTURE[item.kind];
  return (
    <div className={cn("relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground", className)}>
      {picture && picture !== broken ? (
        <img src={picture} alt="" loading="lazy" draggable={false} className="size-full object-cover" onError={() => setBroken(picture)} />
      ) : item.kind === "sound" && item.peaks.length ? (
        <svg viewBox={`0 0 ${item.peaks.length * 3} 100`} preserveAspectRatio="none" className="h-3/5 w-11/12 fill-current" aria-hidden data-testid="media-peaks">
          {item.peaks.map((peak, index) => (
            <rect key={index} x={index * 3 + 0.5} width={2} y={50 - Math.max(2, peak) / 2} height={Math.max(2, peak)} rx={0.8} />
          ))}
        </svg>
      ) : Icon ? (
        <Icon className="size-8" aria-hidden />
      ) : null}
      {!plain && Icon ? (
        <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white tabular-nums">
          <Icon className="size-3" aria-hidden />
          {item.seconds ? deckVideoTime(item.seconds) : null}
        </span>
      ) : null}
    </div>
  );
}
