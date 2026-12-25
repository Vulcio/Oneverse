import { COLLECTION_PARTS, MEDIA_BIN_DAYS, MEDIA_SORTS, type MediaCollection, type MediaItem, type MediaLibrary, type MediaQuery, type MediaSort } from "@oneverse/core";
import { createFileRoute } from "@tanstack/react-router";
import { AudioLines, Building2, Film, Folder, FolderPlus, Image, Images, Layers, Search, Trash2, Upload, User, UsersRound, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CollectionCover } from "@oneverse/planning/components/collection-cover";
import { MediaThumb } from "@oneverse/planning/components/media-thumb";
import { mediaPlace, placeQuery, useMedia } from "@oneverse/planning/use-media";
import { Button } from "@oneverse/ui/components/button";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Dialog, DialogContent, DialogTitle } from "@oneverse/ui/components/dialog";
import { Empty, EmptyDescription, EmptyMedia, EmptyTitle } from "@oneverse/ui/components/empty";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { useMediaQuery } from "@oneverse/ui/hooks/use-media-query";
import { cn } from "@oneverse/ui/lib/utils";
import { apiClient } from "#/lib/api-client";
import { AddMediaDialog, MediaDrop } from "./-media-add";
import { CollectionView, NewCollectionDialog } from "./-media-collection";
import { MediaDetailPanel } from "./-media-detail";

interface MediaSearch {
  /** Whose: as `mediaPlace` names it; left out, one's own. */
  of?: string;
  bin?: boolean;
  /** The one open beside the others. */
  item?: string;
  /** The collection open. */
  collection?: string;
}
const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);

/**
 * Media (issue #910): the photos, videos and sounds one keeps to use again,
 * one's teams' and one's organisations', and those deleted lately (the bin).
 */
export const Route = createFileRoute("/_protected/media")({
  validateSearch: (search: Record<string, unknown>): MediaSearch => ({ of: text(search.of), bin: search.bin === true || undefined, item: text(search.item), collection: text(search.collection) }),
  loader: () => apiClient.listMediaLibraries(),
  component: MediaPage,
});

const PLACE_ICONS: Record<MediaLibrary["scope"], LucideIcon> = { USER: User, TEAM: UsersRound, ORGANIZATION: Building2 };
const KINDS = [
  { kind: undefined, label: "media.all", icon: null },
  { kind: "picture", label: "media.pictures", icon: Image },
  { kind: "video", label: "media.videos", icon: Film },
  { kind: "sound", label: "media.sounds", icon: AudioLines },
] as const satisfies readonly { kind: MediaQuery["kind"]; label: string; icon: LucideIcon | null }[];

function MediaPage() {
  const { t } = useTranslation();
  const libraries = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const beside = useMediaQuery("(min-width: 80rem)");
  const place = search.of ?? "me";
  const library = libraries.find((one) => mediaPlace(one) === place);
  const bin = !!search.bin;
  /** Where files dropped go: one's own when everyone's is shown. */
  const takes = library ?? (place === "all" ? libraries.find((one) => one.scope === "USER") : undefined);
  const [kind, setKind] = useState<MediaQuery["kind"]>(undefined);
  const [q, setQ] = useState("");
  const [unused, setUnused] = useState(false);
  const [sort, setSort] = useState<MediaSort>("newest");
  /** Open to choose files, or with those dropped on the page. */
  const [adding, setAdding] = useState<{ files?: File[] } | null>(null);
  const [making, setMaking] = useState(false);
  const { collections, reloadCollections } = useCollections(place, bin);
  /** Just put in the bin: offered back. */
  const [removed, setRemoved] = useState<MediaItem | null>(null);
  const { items, error, hasMore, adding: reading, more, reload, replace } = useMedia(apiClient, bin ? { all: true, bin: true, kind, q } : { ...placeQuery(place), kind, q, unused, sort });
  const go = (to: MediaSearch) => void navigate({ search: to, replace: true });
  useEffect(() => setRemoved(null), [place, bin]);
  const isAt = (one: string) => !bin && !search.collection && one === place;
  const nameOf = (one: MediaLibrary) => one.name ?? t("media.mine");
  /** Those shown above the rest: not when it's searched for something they aren't. */
  const shown = bin || unused ? [] : collections.filter((one) => (!kind || one.counts[COLLECTION_PARTS[kind]] > 0) && one.name.toLowerCase().includes(q.trim().toLowerCase()));
  const filtered = !!(kind || q.trim() || unused);

  const detail = search.item ? (
    <MediaDetailPanel
      key={search.item}
      id={search.item}
      onClose={() => go({ ...search, item: undefined })}
      onChanged={(item) => replace(item.id, item)}
      onRemoved={(item) => {
        replace(item.id, null);
        setRemoved(item);
        reloadCollections();
        go({ ...search, item: undefined });
      }}
    />
  ) : null;

  return (
    <div className="flex flex-col gap-5" data-testid="media-page">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold">{t("media.title")}</h1>
          <p className="text-sm text-muted-foreground">{bin ? t("media.binned.hint", { count: MEDIA_BIN_DAYS }) : t("media.subtitle")}</p>
        </div>
        {!bin && library?.canAdd ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setMaking(true)} data-testid="collection-new">
              <FolderPlus />
              {t("media.collections.new")}
            </Button>
            <Button onClick={() => setAdding({})} data-testid="media-add">
              <Upload />
              {t("media.add.button")}
            </Button>
          </div>
        ) : null}
      </div>
      <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] xl:grid-cols-[13rem_minmax(0,1fr)_auto]">
        <NativeSelect className="lg:hidden" aria-label={t("media.whose")} value={bin ? "bin" : place} onChange={({ target: { value } }) => go(value === "bin" ? { bin: true } : { of: value })} data-testid="media-place">
          <PlaceOptions libraries={libraries} nameOf={nameOf} />
        </NativeSelect>
        <nav aria-label={t("media.whose")} className="flex flex-col gap-1 max-lg:hidden">
          {libraries.map((one) => (
            <PlaceButton key={mediaPlace(one)} value={mediaPlace(one)} name={nameOf(one)} icon={PLACE_ICONS[one.scope]} current={isAt(mediaPlace(one))} onGo={() => go({ of: mediaPlace(one) })} />
          ))}
          {libraries.length > 1 ? <PlaceButton value="all" name={t("media.everyone")} icon={Layers} current={isAt("all")} onGo={() => go({ of: "all" })} /> : null}
          {bin || !collections.length ? null : (
            <>
              <h2 className="mt-5 px-3 pb-1 text-xs font-medium text-muted-foreground">{!library ? t("media.collections.title") : library.name ? t("media.collections.of", { name: library.name }) : t("media.collections.mine")}</h2>
              {collections.map((one) => (
                <button
                  key={one.id}
                  type="button"
                  aria-current={one.id === search.collection ? "page" : undefined}
                  className={cn("flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-muted", one.id === search.collection && "bg-muted font-medium")}
                  onClick={() => go({ of: search.of, collection: one.id })}
                  data-testid="collection-link"
                  data-name={one.name}
                >
                  <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{one.name}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{one.counts.photos + one.counts.videos + one.counts.sounds}</span>
                </button>
              ))}
            </>
          )}
          <div className="mt-3 flex flex-col">
            <PlaceButton value="bin" name={t("media.bin")} icon={Trash2} current={bin} onGo={() => go({ bin: true })} />
          </div>
        </nav>

        {search.collection && !bin ? (
          <section className="min-w-0 xl:col-span-2">
            <CollectionView key={search.collection} id={search.collection} libraries={libraries} onBack={() => go({ of: search.of })} onChanged={reloadCollections} onUploaded={reload} onDeleted={() => (reloadCollections(), go({ of: search.of }))} />
          </section>
        ) : (
          <section className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap gap-1.5">
                {KINDS.map(({ kind: one, label, icon: Icon }) => (
                  <Button key={label} type="button" size="sm" variant={kind === one ? "default" : "outline"} className="rounded-full" aria-pressed={kind === one} onClick={() => setKind(one)} data-testid={`media-kind-${one ?? "all"}`}>
                    {Icon ? <Icon /> : null}
                    {t(label)}
                  </Button>
                ))}
                {bin ? null : (
                  <Button type="button" size="sm" variant={unused ? "default" : "outline"} className="rounded-full" aria-pressed={unused} onClick={() => setUnused(!unused)} data-testid="media-unused">
                    {t("media.unused")}
                  </Button>
                )}
              </div>
              <div className="flex min-w-0 flex-1 basis-80 gap-2 sm:justify-end">
                <div className="relative min-w-0 flex-1 sm:max-w-64">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <Input className="pl-8" type="search" value={q} maxLength={200} placeholder={t("media.search")} aria-label={t("media.search")} onChange={(event) => setQ(event.target.value)} data-testid="media-search" />
                </div>
                {bin ? null : (
                  <NativeSelect className="w-auto shrink-0 text-sm" aria-label={t("media.sort")} value={sort} onChange={(event) => setSort(event.target.value as MediaSort)} data-testid="media-sort">
                    {MEDIA_SORTS.map((one) => (
                      <option key={one} value={one}>
                        {t(`media.sorts.${one}`)}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </div>
            </div>
            {removed ? <Removed item={removed} onBack={() => (setRemoved(null), reload(), reloadCollections())} /> : null}
            {error ? <FieldError>{error}</FieldError> : null}
            {shown.length ? (
              <>
                <h2 className="font-semibold">{t("media.collections.title")}</h2>
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-4" data-testid="collection-grid">
                  {shown.map((one) => (
                    <li key={one.id}>
                      <button type="button" className="group flex w-full cursor-pointer flex-col gap-1.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background" onClick={() => go({ of: search.of, collection: one.id })} data-testid="collection-card" data-name={one.name}>
                        <CollectionCover collection={one} className="group-hover:opacity-90" />
                        <span className="w-full min-w-0">
                          <span className="block truncate text-sm font-medium">{one.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {[...(place === "all" ? [one.owner.name ?? t("media.mine")] : []), ...(one.sets ? [t("media.collections.inSets", { count: one.sets })] : [])].join(" · ")}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <h2 className="font-semibold">{t("media.collections.everything")}</h2>
              </>
            ) : null}
            {items === null ? (
              error ? null : <Spinner className="mx-auto mt-8 size-6" />
            ) : items.length === 0 ? (
              <Empty data-testid="media-empty">
                <EmptyMedia>{bin ? <Trash2 /> : <Images />}</EmptyMedia>
                <EmptyTitle>{t(filtered ? "media.noneFound" : bin ? "media.binned.empty" : "media.empty")}</EmptyTitle>
                {filtered || bin ? null : <EmptyDescription>{t(library && !library.canAdd ? "media.emptyMember" : "media.emptyHint")}</EmptyDescription>}
              </Empty>
            ) : bin ? (
              <ul className="flex flex-col divide-y rounded-lg border">
                {items.map((item) => (
                  <Binned key={item.id} item={item} whose={item.owner.name ?? t("media.mine")} onGone={() => replace(item.id, null)} />
                ))}
              </ul>
            ) : (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-4" data-testid="media-grid">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="group flex w-full cursor-pointer flex-col gap-1.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                      aria-pressed={item.id === search.item}
                      onClick={() => go({ ...search, item: item.id === search.item ? undefined : item.id })}
                      data-testid="media-item"
                      data-name={item.name}
                    >
                      <MediaThumb item={item} className={cn("group-hover:opacity-90", item.id === search.item && "ring-2 ring-primary ring-offset-2 ring-offset-background")} />
                      <span className="w-full min-w-0">
                        <span className="block truncate text-sm font-medium">{item.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{place === "all" ? (item.owner.name ?? t("media.mine")) : t(`media.kinds.${item.kind}`)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {hasMore ? (
              <Button variant="outline" className="self-center" disabled={reading} onClick={() => void more()} data-testid="media-more">
                {t("media.more")}
              </Button>
            ) : null}
          </section>
        )}

        {detail && !bin && !search.collection && beside ? <aside className="sticky top-20 max-h-[calc(100dvh-6rem)] w-80 self-start overflow-y-auto rounded-lg border p-4 2xl:w-96">{detail}</aside> : null}
      </div>
      {detail && !bin && !search.collection && !beside ? (
        <Dialog open onOpenChange={(open) => !open && go({ ...search, item: undefined })}>
          <DialogContent closable={false} className="max-h-[92dvh] overflow-y-auto p-4">
            <DialogTitle className="sr-only">{t("media.title")}</DialogTitle>
            {detail}
          </DialogContent>
        </Dialog>
      ) : null}
      {making && library ? (
        <NewCollectionDialog
          library={library}
          onClose={() => setMaking(false)}
          onMade={(made) => {
            setMaking(false);
            reloadCollections();
            go({ of: search.of, collection: made.id });
          }}
        />
      ) : null}
      {adding && takes ? <AddMediaDialog library={takes} files={adding.files} onClose={() => setAdding(null)} onAdded={reload} /> : null}
      {search.collection && !bin ? null : <MediaDrop library={takes} bin={bin} paused={!!adding || making || (!!detail && !beside)} onFiles={(files) => setAdding({ files })} />}
    </div>
  );
}

/** The collections of the place looked in; none while they can't be read. */
function useCollections(place: string, bin: boolean) {
  const [found, setFound] = useState<{ place: string; collections: MediaCollection[] } | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (bin) return;
    let live = true;
    apiClient.listMediaCollections(placeQuery(place)).then(
      (collections) => live && setFound({ place, collections }),
      () => live && setFound({ place, collections: [] }),
    );
    return () => {
      live = false;
    };
  }, [place, bin, again]);
  return { collections: found?.place === place ? found.collections : [], reloadCollections: () => setAgain((count) => count + 1) };
}

function PlaceButton({ value, name, icon: Icon, current, onGo }: { value: string; name: string; icon: LucideIcon; current: boolean; onGo: () => void }) {
  return (
    <button type="button" aria-current={current ? "page" : undefined} className={cn("flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-muted", current && "bg-muted font-medium")} onClick={onGo} data-testid={`media-place-${value}`}>
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="truncate">{name}</span>
    </button>
  );
}

function PlaceOptions({ libraries, nameOf }: { libraries: MediaLibrary[]; nameOf: (one: MediaLibrary) => string }) {
  const { t } = useTranslation();
  return (
    <>
      {libraries.map((one) => (
        <option key={mediaPlace(one)} value={mediaPlace(one)}>
          {nameOf(one)}
        </option>
      ))}
      {libraries.length > 1 ? <option value="all">{t("media.everyone")}</option> : null}
      <option value="bin">{t("media.bin")}</option>
    </>
  );
}

/** What was just put in the bin, and back at once. */
function Removed({ item, onBack }: { item: MediaItem; onBack: () => void }) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/50 px-3 py-2 text-sm" data-testid="media-removed">
      <span className="min-w-0 flex-1">{t("media.remove.done", { name: item.name })}</span>
      {error ? <FieldError>{error}</FieldError> : null}
      <Button size="sm" variant="outline" onClick={() => void apiClient.restoreMedia(item.id).then(onBack, (err: unknown) => setError(t("media.failed", { reason: err instanceof Error ? err.message : String(err) })))} data-testid="media-undo">
        {t("media.remove.undo")}
      </Button>
    </div>
  );
}

/** One in the bin: put back, or deleted for good by who may change it. */
function Binned({ item, whose, onGone }: { item: MediaItem; whose: string; onGone: () => void }) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const day = (iso: string) => new Date(iso).toLocaleDateString(i18n.language, { day: "numeric", month: "long" });
  const act = async (what: Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await what;
      onGone();
    } catch (err) {
      setError(t("media.failed", { reason: err instanceof Error ? err.message : String(err) }));
      setBusy(false);
    }
  };
  return (
    <li className="flex flex-wrap items-center gap-3 p-3" data-testid="media-binned" data-name={item.name}>
      <MediaThumb item={item} className="w-28 shrink-0" />
      <div className="flex min-w-0 flex-1 basis-48 flex-col">
        <span className="truncate font-medium">{item.name}</span>
        {item.deletedAt ? (
          <span className="text-xs text-muted-foreground">
            {whose} · {item.deletedBy ? t("bin.deletedBy", { name: item.deletedBy, date: day(item.deletedAt) }) : t("bin.deletedOn", { date: day(item.deletedAt) })}
          </span>
        ) : null}
        {item.purgeAt ? <span className="text-xs text-muted-foreground">{t("bin.purgeOn", { date: day(item.purgeAt) })}</span> : null}
        {error ? <FieldError>{error}</FieldError> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={() => void act(apiClient.restoreMedia(item.id))} data-testid="media-restore">
          {t("bin.restore")}
        </Button>
        {item.canEdit ? <ConfirmButton label={t("bin.deleteForGood")} confirmLabel={t("bin.deleteForGood")} busyLabel={t("bin.deleting")} cancelLabel={t("bin.cancel")} busy={busy} onConfirm={() => act(apiClient.deleteMediaForGood(item.id))} /> : null}
      </div>
    </li>
  );
}
