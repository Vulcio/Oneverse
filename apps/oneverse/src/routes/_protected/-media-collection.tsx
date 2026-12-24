import type { CollectionShown, MediaCollectionDetail, MediaItem, MediaLibrary, SetlistSummary, UpdateMediaCollectionRequest } from "@oneverse/core";
import { ArrowLeft, ChevronLeft, ChevronRight, ListPlus, Pencil, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { addCollectionToSet } from "@oneverse/planning/collection-to-set";
import { COLLECTION_ICONS, useCollectionSize } from "@oneverse/planning/components/collection-cover";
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
import { Part, UsedIn, useSetLabel } from "./-media-detail";

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));
const KINDS = [
  ["photos", "media.pictures"],
  ["audio", "media.sounds"],
] as const;

/** A new collection (issue #910), of photos or of sounds, in one's own Media, a team's or an organisation's. */
export function NewCollectionDialog({ library, onClose, onMade }: { library: MediaLibrary; onClose: () => void; onMade: (collection: MediaCollectionDetail) => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<CollectionShown["kind"]>("photos");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      onMade(await apiClient.createMediaCollection({ ...placeQuery(mediaPlace(library)), name: name.trim(), shown: kind === "photos" ? { kind, seconds: 8 } : { kind } }));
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
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-sm">{t("media.collections.holds")}</legend>
            <div className="flex gap-2">
              {KINDS.map(([one, label]) => {
                const Icon = COLLECTION_ICONS[one];
                return (
                  <Button key={one} type="button" size="sm" variant={kind === one ? "default" : "outline"} className="rounded-full" aria-pressed={kind === one} onClick={() => setKind(one)} data-testid={`collection-new-${one}`}>
                    <Icon />
                    {t(label)}
                  </Button>
                );
              })}
            </div>
          </fieldset>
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
export function CollectionView({ id, onBack, onChanged, onDeleted }: { id: string; onBack: () => void; onChanged: () => void; onDeleted: () => void }) {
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
  const dragged = useRef<string | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    apiClient.getMediaCollection(id).then(
      (found) => {
        if (!live.current) return;
        setCollection(found);
        setItems(found.items);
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
      if (!waiting.current) setItems(changed.items);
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
  const photos = shown.kind === "photos";
  const order = (next: MediaItem[]) => {
    setItems(next);
    void change({ order: next.map((item) => item.id) });
  };
  const moved = (itemId: string, to: number) => {
    const next = [...items];
    const from = next.findIndex((item) => item.id === itemId);
    if (from < 0 || to < 0 || to >= next.length) return next;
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
          <span className="text-sm text-muted-foreground tabular-nums">{size({ ...collection, count: items.length })}</span>
          {canEdit ? (
            <Button variant="outline" className="ml-auto" onClick={() => setPicking(true)} data-testid="collection-add">
              <Plus />
              {t(photos ? "media.collections.addPhotos" : "media.collections.addSounds")}
            </Button>
          ) : null}
        </div>
        {error ? <FieldError>{error}</FieldError> : null}
        {items.length === 0 ? (
          <Empty data-testid="collection-empty">
            <EmptyMedia>{photos ? <COLLECTION_ICONS.photos /> : <COLLECTION_ICONS.audio />}</EmptyMedia>
            <EmptyTitle>{t("media.collections.empty")}</EmptyTitle>
            {canEdit ? <EmptyDescription>{t("media.collections.emptyHint")}</EmptyDescription> : null}
          </Empty>
        ) : (
          <>
            {canEdit ? <p className="text-sm text-muted-foreground">{t("media.collections.orderHint")}</p> : null}
            <ol className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-4" data-testid="collection-items">
              {items.map((item, index) => (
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
                    if (dragged.current !== item.id) setItems(moved(dragged.current, index));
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
                        <Button type="button" variant="ghost" size="icon" className="size-7" disabled={index === 0} aria-label={t("media.collections.earlier", { name: item.name })} onClick={() => order(moved(item.id, index - 1))} data-testid="collection-earlier">
                          <ChevronLeft />
                        </Button>
                        <Button type="button" variant="ghost" size="icon" className="size-7" disabled={index === items.length - 1} aria-label={t("media.collections.later", { name: item.name })} onClick={() => order(moved(item.id, index + 1))} data-testid="collection-later">
                          <ChevronRight />
                        </Button>
                      </>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>

      <aside className="flex flex-col gap-5 self-start rounded-lg border p-4">
        {canEdit ? <Look key={JSON.stringify(shown)} shown={shown} count={items.length} onSave={(next) => change({ shown: next })} /> : null}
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
              <DialogTitle>{t(photos ? "media.collections.addPhotos" : "media.collections.addSounds")}</DialogTitle>
              <DialogDescription>{collection.name}</DialogDescription>
            </DialogHeader>
            <MediaPicker
              api={apiClient}
              only
              kind={photos ? "picture" : "sound"}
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

/** How a set shows or plays it at first. */
function Look({ shown, count, onSave }: { shown: CollectionShown; count: number; onSave: (shown: CollectionShown) => Promise<void> }) {
  return shown.kind === "photos" ? <GalleryLook shown={shown} count={count} onSave={onSave} /> : <PlaylistLook shown={shown} onSave={onSave} />;
}

function GalleryLook({ shown, count, onSave }: { shown: Extract<CollectionShown, { kind: "photos" }>; count: number; onSave: (shown: CollectionShown) => Promise<void> }) {
  const { t } = useTranslation();
  const { look, wrong, fields } = useGalleryLook(shown, count);
  return (
    <LookForm title={t("media.collections.asGallery")} changed={!wrong && (["seconds", "total", "loop", "fit", "style"] as const).some((key) => look[key] !== shown[key])} onSave={() => onSave(look)}>
      {fields}
    </LookForm>
  );
}

function PlaylistLook({ shown, onSave }: { shown: Extract<CollectionShown, { kind: "audio" }>; onSave: (shown: CollectionShown) => Promise<void> }) {
  const { t } = useTranslation();
  const [loop, setLoop] = useState(shown.loop);
  const [title, setTitle] = useState(shown.title);
  return (
    <LookForm title={t("media.collections.asPlaylist")} changed={loop !== shown.loop || title !== shown.title} onSave={() => onSave({ kind: "audio", loop, title })}>
      <Check checked={loop} onChange={setLoop} label={t("sets.media.loopAudio")} testId="set-media-loop" />
      <Check checked={title} onChange={setTitle} label={t("sets.media.showTitle")} testId="set-media-title" />
    </LookForm>
  );
}

function LookForm({ title, changed, onSave, children }: { title: string; changed: boolean; onSave: () => Promise<void>; children: ReactNode }) {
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
      data-testid="collection-look"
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

/** The sets still to come they change, to put it in one. */
function AddToSetDialog({ collection, onClose, onAdded }: { collection: MediaCollectionDetail; onClose: () => void; onAdded: () => void }) {
  const { t } = useTranslation();
  const { sets } = usePlanning();
  const label = useSetLabel();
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
      await addCollectionToSet(apiClient, set.id, collection);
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
          <ul className="flex flex-col divide-y rounded-md border">
            {offered.map((set) => (
              <li key={set.id}>
                <button type="button" disabled={busy} className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-50" onClick={() => void add(set)} data-testid="collection-set">
                  <span className="min-w-0 truncate">{label(set)}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{set.teamName}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {error ? <FieldError>{error}</FieldError> : null}
      </DialogContent>
    </Dialog>
  );
}
