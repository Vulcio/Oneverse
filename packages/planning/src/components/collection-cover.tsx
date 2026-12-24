import { deckVideoTime, type MediaCollection } from "@oneverse/core";
import { AudioLines, Images } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@oneverse/ui/lib/utils";
import { MediaThumb } from "./media-thumb";

/** Its icon, by what it holds. */
export const COLLECTION_ICONS = { photos: Images, audio: AudioLines } as const;

/** How many photos or sounds it holds, and how long the sounds play. */
export function useCollectionSize() {
  const { t } = useTranslation();
  return ({ shown, count, seconds }: Pick<MediaCollection, "shown" | "count" | "seconds">) => (shown.kind === "photos" ? t("media.collections.photos", { count }) : [t("media.collections.sounds", { count }), ...(seconds ? [deckVideoTime(seconds)] : [])].join(" · "));
}

/** A collection of Media (issue #910), small: its first three, and how many it holds. */
export function CollectionCover({ collection, className }: { collection: MediaCollection; className?: string }) {
  const size = useCollectionSize();
  const [first, ...others] = collection.first;
  const Icon = COLLECTION_ICONS[collection.shown.kind];
  return (
    <span className={cn("relative flex aspect-video w-full gap-0.5 overflow-hidden rounded-md bg-muted text-muted-foreground", className)}>
      {first ? <MediaThumb item={first} plain className="aspect-auto h-full min-w-0 flex-2 rounded-none" /> : <Icon className="m-auto size-8" aria-hidden />}
      {others.length ? (
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          {others.map((item) => (
            <MediaThumb key={item.id} item={item} plain className="aspect-auto min-h-0 flex-1 rounded-none" />
          ))}
        </span>
      ) : null}
      <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white tabular-nums">
        <Icon className="size-3" aria-hidden />
        {size(collection)}
      </span>
    </span>
  );
}
