import type { ApiClient, MediaItem, MediaLibrary } from "@oneverse/core";
import { ChevronLeft, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { cn } from "@oneverse/ui/lib/utils";
import { mediaPlace, placeQuery, useMedia } from "../use-media";
import { MediaThumb } from "./media-thumb";

const KINDS = [
  ["", "media.all"],
  ["picture", "media.pictures"],
  ["video", "media.videos"],
  ["sound", "media.sounds"],
] as const;

/** Something taken from Media (issue #910), in place of the form that asked for it, or in a dialog: one, or several numbered in the order they're picked. */
export function MediaPicker({ api, kind, files, teamId, organizationId, multiple, onPick, onBack }: { api: ApiClient; /** Left out, all of them, and a menu to choose. */ kind?: "picture" | "video" | "sound"; /** Only files: no YouTube videos. */ files?: boolean; /** Whose Media is looked in first. */ teamId?: string | null; organizationId?: string | null; multiple?: boolean; onPick: (items: MediaItem[]) => void; /** Back to the form; left out in a dialog, which has its own title. */ onBack?: () => void }) {
  const { t } = useTranslation();
  const [libraries, setLibraries] = useState<MediaLibrary[]>([]);
  const [place, setPlace] = useState("all");
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<(typeof KINDS)[number][0]>("");
  const [chosen, setChosen] = useState<MediaItem[]>([]);
  useEffect(() => {
    let live = true;
    // Whose isn't asked when that can't be read: everything is offered.
    api.listMediaLibraries().then((all) => {
      if (!live) return;
      setLibraries(all);
      const first = all.find((one) => !!one.id && one.id === (teamId ?? organizationId));
      if (first) setPlace(mediaPlace(first));
    }, () => undefined);
    return () => {
      live = false;
    };
  }, [api, teamId, organizationId]);
  const { items, error, hasMore, adding, more } = useMedia(api, { ...placeQuery(place), kind: kind ?? (only || undefined), files, q });

  const pick = (item: MediaItem) => {
    if (!multiple) return onPick([item]);
    setChosen((now) => (now.some((one) => one.id === item.id) ? now.filter((one) => one.id !== item.id) : [...now, item]));
  };
  return (
    <div className="flex flex-col gap-3" data-testid="media-picker">
      {onBack ? (
        <div className="flex items-center gap-1">
          <Button type="button" variant="ghost" size="icon" className="-ml-2 size-8" aria-label={t("media.picker.back")} onClick={onBack} data-testid="media-picker-back">
            <ChevronLeft />
          </Button>
          <h3 className="font-medium">{t("media.picker.title")}</h3>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <NativeSelect className="min-w-0 flex-1 basis-40 text-sm" aria-label={t("media.picker.from")} value={place} onChange={(event) => setPlace(event.target.value)} data-testid="media-picker-place">
          <option value="all">{t("media.everyone")}</option>
          {libraries.map((one) => (
            <option key={mediaPlace(one)} value={mediaPlace(one)}>
              {one.name ?? t("media.mine")}
            </option>
          ))}
        </NativeSelect>
        {kind ? null : (
          <NativeSelect className="min-w-0 flex-1 basis-28 text-sm" aria-label={t("media.picker.kind")} value={only} onChange={(event) => setOnly(event.target.value as typeof only)} data-testid="media-picker-kind">
            {KINDS.map(([one, label]) => (
              <option key={one} value={one}>
                {t(label)}
              </option>
            ))}
          </NativeSelect>
        )}
        <div className="relative min-w-0 flex-1 basis-40">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            className="pl-8"
            type="search"
            value={q}
            maxLength={200}
            placeholder={t("media.search")}
            aria-label={t("media.search")}
            onChange={(event) => setQ(event.target.value)}
            // Found as it's typed: Enter doesn't send the form this may be in.
            onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
            data-testid="media-picker-search"
          />
        </div>
      </div>
      {error ? <FieldError>{error}</FieldError> : null}
      {items === null ? (
        error ? null : <Spinner className="mx-auto size-5" />
      ) : items.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground" data-testid="media-picker-empty">
          {t(q ? "media.noneFound" : "media.empty")}
        </p>
      ) : (
        <ul className="grid max-h-[45vh] grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-3 overflow-y-auto p-1">
          {items.map((item) => {
            const at = chosen.findIndex((one) => one.id === item.id);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  aria-pressed={multiple ? at >= 0 : undefined}
                  className="group flex w-full cursor-pointer flex-col gap-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => pick(item)}
                  data-testid="media-picker-item"
                  data-name={item.name}
                >
                  <span className="relative block w-full">
                    <MediaThumb item={item} className={cn("group-hover:opacity-90", at >= 0 && "ring-2 ring-primary ring-offset-2 ring-offset-background")} />
                    {at >= 0 ? <span className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full border-2 border-white bg-primary text-xs font-medium text-primary-foreground tabular-nums">{at + 1}</span> : null}
                  </span>
                  <span className="w-full truncate text-sm">{item.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {hasMore ? (
        <Button type="button" variant="outline" size="sm" className="self-center" disabled={adding} onClick={() => void more()} data-testid="media-more">
          {t("media.more")}
        </Button>
      ) : null}
      {multiple ? (
        <div className="flex items-center justify-between gap-3">
          <p role="status" className="text-sm text-muted-foreground">
            {chosen.length ? t("media.picker.chosen", { count: chosen.length }) : t("media.picker.none")}
          </p>
          <Button type="button" disabled={!chosen.length} onClick={() => onPick(chosen)} data-testid="media-picker-add">
            {t("media.picker.add", { count: chosen.length })}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
