import { COLLECTION_PARTS, type CollectionPart, type CollectionShown, type MediaCollectionDetail, type MediaItem, type MediaLibrary, type SetlistSummary, type UpdateMediaCollectionRequest } from "@oneverse/core";
import { ArrowLeft, ChevronLeft, ChevronRight, Folder, ListPlus, Pencil, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { addCollectionToSet } from "@oneverse/planning/collection-to-set";
import { COLLECTION_PART_LIST, useCollectionSize } from "@oneverse/planning/components/collection-cover";
import { useGalleryLook } from "@oneverse/planning/components/gallery-look";
import { MediaPicker } from "@oneverse/planning/components/media-picker";
import { MediaThumb } from "@oneverse/planning/components/media-thumb";
import { Check, Field } from "@oneverse/planning/components/set-media-fields";
import { HostLink, usePlanning } from "@oneverse/planning/host";
import { mediaPlace, placeQuery } from "@oneverse/planning/use-media";
import { Button } from "@oneverse/ui/components/button";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { Empty, EmptyDescription, EmptyMedia, EmptyTitle } from "@oneverse/ui/components/empty";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Spinner } from "@oneverse/ui/components/spinner";
import { apiClient } from "#/lib/api-client";
import { AddMediaDialog, MediaDrop } from "./-media-add";
import { Part, UsedIn, useSetLabel } from "./-media-detail";

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));
/** What each part is in a set. */
const PART_HINTS = { photos: "media.collections.photosAre", videos: "media.collections.videosAre", sounds: "media.collections.soundsAre" } as const satisfies Record<CollectionPart, string>;
const PART_NAMES = { photos: "media.pictures", videos: "media.videos", sounds: "media.sounds" } as const satisfies Record<CollectionPart, string>;
/** Its photos, then its videos, then its sounds, each in the collection's order: that's how sets take them. */
const inParts = (items: readonly MediaItem[]) => COLLECTION_PART_LIST.flatMap((part) => items.filter((item) => COLLECTION_PARTS[item.kind] === part));

/** A new collection (issue #910), in one's own Media, a team's or an organisation's. */
export function NewCollectionDialog({ library, onClose, onMade }: { library: MediaLibrary; onClose: () => void; onMade: (collection: MediaCollectionDetail) => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      onMade(await apiClient.createMediaCollection({ ...placeQuery(mediaPlace(library)), name: name.trim() }));
    } catch (err) {
      setError(t("media.failed", { reason: reason(err) }));
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent data-testid="collection-new-dialog">
        <DialogHeader>
          <DialogTitle>{t("media.collections.new")}</DialogTitle>
          <DialogDescription>{t("media.collections.newHint")}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim() && !busy) void create();
          }}
        >
          <Field label={t("media.detail.name")}>
            <Input autoFocus value={name} maxLength={120} onChange={(event) => setName(event.target.value)} data-testid="collection-new-name" />
          </Field>
          {error ? <FieldError>{error}</FieldError> : null}
          <Button type="submit" className="self-end" disabled={busy || !name.trim()} data-testid="collection-create">
            {t("media.collections.create")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** One collection open: what it holds, in order, how sets show or play it at first, and the sets it's in. */
export function CollectionView({ id, libraries, onBack, onChanged, onUploaded, onDeleted }: { id: string; libraries: MediaLibrary[]; onBack: () => void; onChanged: () => void; /** Files dropped here are in its Media too. */ onUploaded: () => void; onDeleted: () => void }) {
  const { t } = useTranslation();
  const size = useCollectionSize();
  const { sets } = usePlanning();
  const [collection, setCollection] = useState<MediaCollectionDetail | null>(null);
  /** As it's shown while it's dragged, before the server has it. */
  const [items, setItems] = useState<MediaItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [dropped, setDropped] = useState<File[] | null>(null);
  const dragged = useRef<string | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    apiClient.getMediaCollection(id).then(
      (found) => {
        if (!live.current) return;
        setCollection(found);
        setItems(inParts(found.items));
      },
      (err: unknown) => live.current && setError(t("media.failed", { reason: reason(err) })),
    );
    return () => {
      live.current = false;
    };
  }, [id]);

  /** One change after the other; the list is the server's again once the last one is made. */
  const line = useRef(Promise.resolve());
  const waiting = useRef(0);
  const change = (data: UpdateMediaCollectionRequest): Promise<void> => {
    waiting.current += 1;
    setError(null);
    line.current = line.current.then(async () => {
      let changed: MediaCollectionDetail | null = null;
      try {
        changed = await apiClient.updateMediaCollection(id, data);
      } catch (err) {
        if (live.current) setError(t("media.failed", { reason: reason(err) }));
        // As it is there, not as it was asked.
        changed = await apiClient.getMediaCollection(id).catch(() => null);
      }
      waiting.current -= 1;
      if (!live.current || !changed) return;
      setCollection(changed);
      if (!waiting.current) setItems(inParts(changed.items));
      onChanged();
    });
    return line.current;
  };

  if (!collection)
    return (
      <div className="flex flex-col items-start gap-3">
        <BackButton onBack={onBack} />
        {error ? <FieldError>{error}</FieldError> : <Spinner className="size-6" />}
      </div>
    );
  const { canEdit, owner, shown } = collection;
  const library = libraries.find((one) => one.scope === owner.scope && one.id === owner.id);
  const has = (part: CollectionPart) => items.some((item) => COLLECTION_PARTS[item.kind] === part);
  const order = (next: MediaItem[]) => {
    setItems(next);
    void change({ order: next.map((item) => item.id) });
  };
  /** In the place of another of the same part. */
  const moved = (itemId: string, place: MediaItem | undefined) => {
    const next = [...items];
    const from = next.findIndex((item) => item.id === itemId);
    const to = next.findIndex((item) => item.id === place?.id);
    if (from < 0 || to < 0 || COLLECTION_PARTS[next[from]!.kind] !== COLLECTION_PARTS[next[to]!.kind]) return next;
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
  };
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]" data-testid="collection">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <BackButton onBack={onBack} />
          {renaming === null ? (
            <>
              <h2 className="min-w-0 text-lg font-semibold break-words">{collection.name}</h2>
              {canEdit ? (
                <Button variant="ghost" size="icon" className="size-8" aria-label={t("media.collections.rename")} onClick={() => setRenaming(collection.name)} data-testid="collection-rename">
                  <Pencil />
                </Button>
              ) : null}
            </>
          ) : (
            <form
              className="flex min-w-0 flex-1 gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const name = renaming.trim();
                if (name && name !== collection.name) void change({ name });
                setRenaming(null);
              }}
            >
              <Input autoFocus className="max-w-72" value={renaming} maxLength={120} aria-label={t("media.detail.name")} onChange={(event) => setRenaming(event.target.value)} data-testid="collection-name" />
              <Button type="submit" variant="outline">
                {t("media.collections.saveName")}
              </Button>
            </form>
          )}
          <span className="text-sm text-muted-foreground tabular-nums">{size(collection)}</span>
          {canEdit ? (
            <Button variant="outline" className="ml-auto" onClick={() => setPicking(true)} data-testid="collection-add">
              <Plus />
              {t("media.collections.add")}
            </Button>
          ) : null}
        </div>
        {error ? <FieldError>{error}</FieldError> : null}
        {items.length === 0 ? (
          <Empty data-testid="collection-empty">
            <EmptyMedia><Folder /></EmptyMedia>
            <EmptyTitle>{t("media.collections.empty")}</EmptyTitle>
            {canEdit ? <EmptyDescription>{t("media.collections.emptyHint")}</EmptyDescription> : null}
          </Empty>
        ) : (
          <>
            {canEdit ? <p className="text-sm text-muted-foreground">{t("media.collections.orderHint")}</p> : null}
            {COLLECTION_PART_LIST.filter(has).map((part) => (
              <section key={part} className="flex flex-col gap-3" data-testid={`collection-${part}`}>
                <h3 className="flex flex-wrap items-baseline gap-x-2 font-medium">
                  {t(PART_NAMES[part])}
                  <span className="text-sm font-normal text-muted-foreground">{t(PART_HINTS[part])}</span>
                </h3>
                <ol className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-4">
                  {items.filter((item) => COLLECTION_PARTS[item.kind] === part).map((item, index, all) => (
                    <li
                      key={item.id}
                      className="flex min-w-0 flex-col gap-1"
                      draggable={canEdit}
                      onDragStart={(event) => {
                        dragged.current = item.id;
                        event.dataTransfer.effectAllowed = "move";
                      }}
                      onDragOver={(event) => {
                        if (!dragged.current) return;
                        event.preventDefault();
                        if (dragged.current !== item.id) setItems(moved(dragged.current, item));
                      }}
                      onDragEnd={() => {
                        dragged.current = null;
                        order(items);
                      }}
                      data-testid="collection-item"
                      data-name={item.name}
                    >
                      <div className="relative">
                        <MediaThumb item={item} className={canEdit ? "cursor-grab" : undefined} />
                        <span className="absolute top-1.5 left-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-black/70 px-1.5 text-xs font-medium text-white tabular-nums">{index + 1}</span>
                        {canEdit ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="icon"
                            className="absolute top-1 right-1 size-7"
                            aria-label={t("media.collections.takeOut", { name: item.name })}
                            onClick={() => {
                              setItems(items.filter((one) => one.id !== item.id));
                              void change({ remove: [item.id] });
                            }}
                            data-testid="collection-take-out"
                          >
                            <X />
                          </Button>
                        ) : null}
                      </div>
                      <div className="flex items-center">
                        <span className="min-w-0 flex-1 truncate text-sm">{item.name}</span>
                        {canEdit ? (
                          <>
                            <Button type="button" variant="ghost" size="icon" className="size-7" disabled={index === 0} aria-label={t("media.collections.earlier", { name: item.name })} onClick={() => order(moved(item.id, all[index - 1]))} data-testid="collection-earlier">
                              <ChevronLeft />
                            </Button>
                            <Button type="button" variant="ghost" size="icon" className="size-7" disabled={index === all.length - 1} aria-label={t("media.collections.later", { name: item.name })} onClick={() => order(moved(item.id, all[index + 1]))} data-testid="collection-later">
                              <ChevronRight />
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </>
        )}
      </div>

      <aside className="flex flex-col gap-5 self-start rounded-lg border p-4">
        {canEdit && has("photos") ? <GalleryLook key={JSON.stringify(shown.photos)} shown={shown.photos} count={collection.counts.photos} onSave={(photos) => change({ shown: { ...shown, photos } })} /> : null}
        {canEdit && has("sounds") ? <PlaylistLook key={JSON.stringify(shown.audio)} shown={shown.audio} onSave={(audio) => change({ shown: { ...shown, audio } })} /> : null}
        <Part title={t("media.collections.usedIn")}>{collection.uses.sets.length + collection.uses.others.sets ? <UsedIn uses={{ ...collection.uses, decks: [], quizzes: [] }} /> : <p className="text-sm text-muted-foreground">{t("media.collections.notUsed")}</p>}</Part>
        <div className="flex flex-wrap gap-2">
          {sets && items.length ? (
            <Button variant="outline" size="sm" onClick={() => setAdding(true)} data-testid="collection-to-set">
              <ListPlus />
              {t("media.collections.addToSet")}
            </Button>
          ) : null}
          {canEdit ? (
            <ConfirmButton
              label={t("media.collections.delete")}
              confirmLabel={t("media.collections.deleteConfirm")}
              busyLabel={t("media.collections.deleting")}
              cancelLabel={t("media.collections.cancel")}
              busy={deleting}
              onConfirm={async () => {
                setDeleting(true);
                setError(null);
                try {
                  await apiClient.deleteMediaCollection(id);
                  onDeleted();
                } catch (err) {
                  setError(t("media.failed", { reason: reason(err) }));
                  setDeleting(false);
                }
              }}
            />
          ) : (
            <p className="text-xs text-muted-foreground">{t("media.collections.onlyAdmins")}</p>
          )}
        </div>
      </aside>

      {picking ? (
        <Dialog open onOpenChange={(open) => !open && setPicking(false)}>
          <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl" data-testid="collection-add-dialog">
            <DialogHeader>
              <DialogTitle>{t("media.collections.add")}</DialogTitle>
              <DialogDescription>{collection.name}</DialogDescription>
            </DialogHeader>
            <MediaPicker
              api={apiClient}
              only
              teamId={owner.scope === "TEAM" ? owner.id : null}
              organizationId={owner.scope === "ORGANIZATION" ? owner.id : null}
              multiple
              onPick={(picked) => {
                setPicking(false);
                void change({ add: picked.map((item) => item.id) });
              }}
            />
          </DialogContent>
        </Dialog>
      ) : null}
      <MediaDrop library={library} collection={canEdit ? collection.name : undefined} paused={picking || adding || !!dropped} onFiles={setDropped} />
      {dropped && library ? (
        <AddMediaDialog
          library={library}
          files={dropped}
          onClose={() => setDropped(null)}
          onAdded={(added) => {
            onUploaded();
            if (canEdit) void change({ add: added.map((item) => item.id) });
          }}
        />
      ) : null}
      {adding ? <AddToSetDialog collection={collection} onClose={() => setAdding(false)} onAdded={() => void apiClient.getMediaCollection(id).then((found) => live.current && setCollection(found), () => undefined)} /> : null}
    </div>
  );
}

function BackButton({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation();
  return (
    <Button variant="ghost" size="icon" className="-ml-2 size-8" aria-label={t("media.collections.back")} onClick={onBack} data-testid="collection-back">
      <ArrowLeft />
    </Button>
  );
}

/** How a set shows its photos at first. */
function GalleryLook({ shown, count, onSave }: { shown: CollectionShown["photos"]; count: number; onSave: (shown: CollectionShown["photos"]) => Promise<void> }) {
  const { t } = useTranslation();
  const { look, wrong, fields } = useGalleryLook({ kind: "photos", ...shown }, count);
  return (
    <LookForm title={t("media.collections.asGallery")} testId="collection-gallery" changed={!wrong && (["seconds", "total", "loop", "fit", "style"] as const).some((key) => look[key] !== shown[key])} onSave={() => onSave({ seconds: look.seconds, total: look.total, loop: look.loop, fit: look.fit, style: look.style })}>
      {fields}
    </LookForm>
  );
}

/** How it plays its sounds. */
function PlaylistLook({ shown, onSave }: { shown: CollectionShown["audio"]; onSave: (shown: CollectionShown["audio"]) => Promise<void> }) {
  const { t } = useTranslation();
  const [loop, setLoop] = useState(shown.loop);
  const [title, setTitle] = useState(shown.title);
  return (
    <LookForm title={t("media.collections.asPlaylist")} testId="collection-playlist" changed={loop !== shown.loop || title !== shown.title} onSave={() => onSave({ loop, title })}>
      <Check checked={loop} onChange={setLoop} label={t("sets.media.loopAudio")} testId="collection-audio-loop" />
      <Check checked={title} onChange={setTitle} label={t("sets.media.showTitle")} testId="collection-audio-title" />
    </LookForm>
  );
}

function LookForm({ title, testId, changed, onSave, children }: { title: string; testId: string; changed: boolean; onSave: () => Promise<void>; children: ReactNode }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!changed || busy) return;
        setBusy(true);
        void onSave().finally(() => setBusy(false));
      }}
      data-testid={testId}
    >
      <Part title={title}>
        <p className="text-xs text-muted-foreground">{t("media.collections.startsWith")}</p>
        {children}
      </Part>
      {changed ? (
        <Button type="submit" size="sm" className="self-start" disabled={busy} data-testid="collection-save-look">
          {t("media.collections.save")}
        </Button>
      ) : null}
    </form>
  );
}

/** The sets still to come they change, to put it in one: all of it, or some of its parts. */
function AddToSetDialog({ collection, onClose, onAdded }: { collection: MediaCollectionDetail; onClose: () => void; onAdded: () => void }) {
  const { t } = useTranslation();
  const { sets } = usePlanning();
  const label = useSetLabel();
  const size = useCollectionSize();
  const parts = COLLECTION_PART_LIST.filter((part) => collection.counts[part]);
  const [left, setLeft] = useState<CollectionPart[]>([]);
  const taken = parts.filter((part) => !left.includes(part));
  const [offered, setOffered] = useState<SetlistSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<SetlistSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    apiClient.listSetlists().then(
      (all) => live && setOffered(all.filter((set) => set.canEdit && !set.past && !set.archived).sort((a, b) => (a.eventDate ?? "9").localeCompare(b.eventDate ?? "9"))),
      (err: unknown) => live && setError(t("media.failed", { reason: reason(err) })),
    );
    return () => {
      live = false;
    };
  }, []);
  const add = async (set: SetlistSummary) => {
    setBusy(true);
    setError(null);
    try {
      await addCollectionToSet(apiClient, set.id, collection, taken);
      setDone(set);
      onAdded();
    } catch (err) {
      setError(t("media.failed", { reason: reason(err) }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto" data-testid="collection-set-dialog">
        <DialogHeader>
          <DialogTitle>{t("media.collections.addToSet")}</DialogTitle>
          <DialogDescription>{t("media.collections.addToSetHint")}</DialogDescription>
        </DialogHeader>
        {done && sets ? (
          <div role="status" className="flex flex-wrap items-center gap-3 text-sm" data-testid="collection-set-added">
            <span className="min-w-0 flex-1">{t("media.collections.added", { name: label(done) })}</span>
            <HostLink href={sets.href(done.id)} className="font-medium text-primary hover:underline">
              {t("media.collections.openSet")}
            </HostLink>
          </div>
        ) : offered === null ? (
          error ? null : <Spinner className="mx-auto size-5" />
        ) : offered.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("media.collections.noSets")}</p>
        ) : (
          <>
            {parts.length > 1 ? (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-medium">{t("media.collections.what")}</legend>
                {parts.map((part) => (
                  <Check key={part} checked={!left.includes(part)} onChange={(checked) => setLeft((now) => (checked ? now.filter((one) => one !== part) : [...now, part]))} label={`${size(collection, part)} - ${t(PART_HINTS[part])}`} testId={`collection-take-${part}`} />
                ))}
              </fieldset>
            ) : null}
            <ul className="flex flex-col divide-y rounded-md border">
              {offered.map((set) => (
                <li key={set.id}>
                  <button type="button" disabled={busy || !taken.length} className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-50" onClick={() => void add(set)} data-testid="collection-set">
                    <span className="min-w-0 truncate">{label(set)}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{set.teamName}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {error ? <FieldError>{error}</FieldError> : null}
      </DialogContent>
    </Dialog>
  );
}
