import { deckVideoTime, type CollectionPart, type MediaCollection } from "@oneverse/core";
import { AudioLines, Film, Folder, Image } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@oneverse/ui/lib/utils";
import { MediaThumb } from "./media-thumb";

/** What a collection holds, in the order it's shown. */
export const COLLECTION_PART_LIST = ["photos", "videos", "sounds"] as const satisfies CollectionPart[];
export const COLLECTION_ICONS = { photos: Image, videos: Film, sounds: AudioLines } as const;

type Sized = Pick<MediaCollection, "counts" | "seconds">;

/** How many of each it holds, in words, and how long its sounds play; or only of one part. */
export function useCollectionSize() {
  const { t } = useTranslation();
  const part = ({ counts, seconds }: Sized, one: CollectionPart) => [t(`media.collections.${one}`, { count: counts[one] }), ...(one === "sounds" && seconds ? [deckVideoTime(seconds)] : [])].join(" · ");
  return (collection: Sized, only?: CollectionPart) =>
    only
      ? part(collection, only)
      : COLLECTION_PART_LIST.filter((one) => collection.counts[one])
          .map((one) => part(collection, one))
          .join(", ");
}

/** A collection of Media (issue #910), small: its first three, and how many of each it holds, or of the part that's taken. */
export function CollectionCover({ collection, part, className }: { collection: MediaCollection; part?: CollectionPart; className?: string }) {
  const size = useCollectionSize();
  const [first, ...others] = collection.first;
  const parts = part ? [part] : COLLECTION_PART_LIST.filter((one) => collection.counts[one]);
  return (
    <span className={cn("relative flex aspect-video w-full gap-0.5 overflow-hidden rounded-md bg-muted text-muted-foreground", className)}>
      {first ? <MediaThumb item={first} plain className="aspect-auto h-full min-w-0 flex-2 rounded-none" /> : <Folder className="m-auto size-8" aria-hidden />}
      {others.length ? (
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          {others.map((item) => (
            <MediaThumb key={item.id} item={item} plain className="aspect-auto min-h-0 flex-1 rounded-none" />
          ))}
        </span>
      ) : null}
      {parts.length ? (
        <span className="absolute bottom-1.5 left-1.5 flex items-center gap-2 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white tabular-nums">
          {parts.map((one) => {
            const Icon = COLLECTION_ICONS[one];
            return (
              <span key={one} className="flex items-center gap-1">
                <Icon className="size-3" aria-hidden />
                {parts.length === 1 ? (
                  size(collection, one)
                ) : (
                  <>
                    <span aria-hidden>{collection.counts[one]}</span>
                    <span className="sr-only">{size(collection, one)}</span>
                  </>
                )}
              </span>
            );
          })}
        </span>
      ) : null}
    </span>
  );
}
