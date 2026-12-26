import { deckReadVideoTime, deckVideoTime, MEDIA_BIN_DAYS, type MediaDetail, type MediaItem, type MediaUse, type MediaUses } from "@oneverse/core";
import { CalendarDays, Download, ListChecks, ListMusic, Presentation, Trash2, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { MediaThumb } from "@oneverse/planning/components/media-thumb";
import { PhotoCropper } from "@oneverse/planning/components/photo-cropper";
import { Field, Trimmer } from "@oneverse/planning/components/set-media-fields";
import { HostLink, usePlanning } from "@oneverse/planning/host";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Spinner } from "@oneverse/ui/components/spinner";
import { formatSetDay } from "@oneverse/ui/lib/dates";
import { downloadBlob } from "@oneverse/ui/lib/download";
import { formatBytes } from "@oneverse/ui/lib/format-bytes";
import { apiClient } from "#/lib/api-client";

const exact = { exact: true };

/** One of Media (issue #910): what it is, how it's usually shown, where it's used; renamed, downloaded, put in the bin. */
export function MediaDetailPanel({ id, onClose, onChanged, onRemoved }: { id: string; onClose: () => void; onChanged: (item: MediaItem) => void; onRemoved: (item: MediaItem) => void }) {
  const { t } = useTranslation();
  const [item, setItem] = useState<MediaDetail | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const failed = (err: unknown) => setError(t("media.failed", { reason: err instanceof Error ? err.message : String(err) }));
  useEffect(() => {
    let live = true;
    apiClient.getMedia(id).then(
      (found) => {
        if (!live) return;
        setItem(found);
        setName(found.name);
      },
      (err: unknown) => live && failed(err),
    );
    return () => {
      live = false;
    };
  }, [id]);

  const doing = async (what: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await what();
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  };
  const change = (to: { name?: string; use?: MediaUse | null }) =>
    doing(async () => {
      const changed = await apiClient.updateMedia(id, to);
      setItem((was) => was && { ...was, ...changed });
      onChanged(changed);
      setEditing(false);
    });

  if (!item)
    return (
      <div className="flex items-start justify-between gap-3">
        {error ? <FieldError>{error}</FieldError> : <Spinner className="size-5" />}
        <CloseButton onClose={onClose} />
      </div>
    );
  const facts = [t(`media.kinds.${item.kind}`), item.width && item.height ? `${item.width} × ${item.height}` : null, item.seconds ? deckVideoTime(item.seconds) : null, item.sizeBytes ? formatBytes(item.sizeBytes) : null, item.addedBy ? t("media.detail.addedBy", { name: item.addedBy }) : null];
  const { use } = item;
  const usual = use?.crop || use?.focus ? t("media.detail.cropped") : use?.end ? t("media.detail.part", { from: deckVideoTime(use.start ?? 0, exact), to: deckVideoTime(use.end, exact) }) : use?.start ? t("media.detail.partToEnd", { from: deckVideoTime(use.start, exact) }) : t("media.detail.whole");
  return (
    <div className="flex flex-col gap-5" data-testid="media-detail">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold break-words">{item.name}</h2>
          <p className="text-xs text-muted-foreground">{facts.filter(Boolean).join(" · ")}</p>
        </div>
        <CloseButton onClose={onClose} />
      </div>
      {item.kind === "picture" && item.url ? (
        <img src={item.url} alt={item.name} className="max-h-72 w-full rounded-md bg-muted object-contain" />
      ) : item.kind === "video" && item.url ? (
        <video src={item.url} poster={item.preview ?? undefined} controls playsInline preload="none" className="max-h-72 w-full rounded-md bg-black" />
      ) : (
        <>
          <MediaThumb item={item} />
          {item.kind === "sound" && item.url ? <audio src={item.url} controls preload="none" className="w-full" /> : null}
        </>
      )}
      {item.canEdit ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void change({ name: name.trim() });
          }}
        >
          <Field label={t("media.detail.name")}>
            <Input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} data-testid="media-name" />
          </Field>
          {name.trim() && name.trim() !== item.name ? (
            <Button type="submit" size="sm" className="self-start" disabled={busy} data-testid="media-rename">
              {t("media.detail.rename")}
            </Button>
          ) : null}
        </form>
      ) : null}
      <Part title={t("media.detail.usual")}>
        <p className="text-sm" data-testid="media-usual">
          {usual}
        </p>
        {item.canEdit ? (
          <>
            <Button type="button" size="sm" variant="outline" className="self-start" onClick={() => setEditing(true)} data-testid="media-change-use">
              {t(item.kind === "picture" ? "media.detail.changeCrop" : "media.detail.changePart")}
            </Button>
            <p className="text-xs text-muted-foreground">{t("media.detail.usualHint")}</p>
          </>
        ) : null}
      </Part>
      <Part title={t("media.detail.usedIn")}>
        <UsedIn uses={item.uses} />
      </Part>
      {error ? <FieldError>{error}</FieldError> : null}
      <div className="flex flex-wrap gap-2">
        {item.url ? (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              void doing(async () => {
                const answer = await fetch(item.url!);
                if (!answer.ok) throw new Error(String(answer.status));
                downloadBlob(await answer.blob(), item.filename ?? item.name);
              })
            }
            data-testid="media-download"
          >
            <Download />
            {t("media.detail.download")}
          </Button>
        ) : null}
        {item.canEdit ? (
          <Button variant="outline" className="text-destructive" disabled={busy} onClick={() => setRemoving(true)} data-testid="media-delete">
            <Trash2 />
            {t("media.detail.delete")}
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">{t("media.detail.onlyAdmins")}</p>
        )}
      </div>
      {editing ? <UseDialog item={item} busy={busy} error={error} onClose={() => setEditing(false)} onSave={(to) => void change({ use: to })} /> : null}
      {removing ? (
        <RemoveDialog
          item={item}
          busy={busy}
          error={error}
          onClose={() => setRemoving(false)}
          onRemove={() =>
            void doing(async () => {
              await apiClient.deleteMedia(id);
              onRemoved(item);
            })
          }
        />
      ) : null}
    </div>
  );
}

function CloseButton({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Button variant="ghost" size="icon" className="-mt-1 -mr-1 size-8 shrink-0" aria-label={t("media.detail.close")} onClick={onClose} data-testid="media-close">
      <X />
    </Button>
  );
}

export function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

export function useSetLabel() {
  const { t, i18n } = useTranslation();
  return (set: Pick<MediaUses["sets"][number], "name" | "eventDate">) => [set.name ?? t("media.detail.untitledSet"), set.eventDate ? formatSetDay(set.eventDate, i18n.language) : t("media.detail.noDate")].join(", ");
}

export function UsedIn({ uses }: { uses: MediaUses }) {
  const { t } = useTranslation();
  const { sets, slides } = usePlanning();
  const label = useSetLabel();
  const link = "flex min-w-0 items-center gap-2 text-sm hover:underline";
  const icon = "size-4 shrink-0 text-muted-foreground";
  const inSlides = (path: string, name: string, picture: ReactNode) =>
    slides ? (
      <a href={`${slides}${path}`} className={link}>
        {picture}
        <span className="truncate">{name}</span>
      </a>
    ) : (
      <span className="flex min-w-0 items-center gap-2 text-sm">
        {picture}
        <span className="truncate">{name}</span>
      </span>
    );
  if (!uses.sets.length && !uses.decks.length && !uses.quizzes.length && !uses.events?.length && !uses.others.sets) return <p className="text-sm text-muted-foreground">{t("media.detail.notUsed")}</p>;
  return (
    <ul className="flex flex-col gap-1.5" data-testid="media-uses">
      {uses.sets.map((set) => (
        <li key={set.id} data-testid="media-use-set">
          {sets ? (
            <HostLink href={sets.href(set.id)} className={link}>
              <ListMusic className={icon} aria-hidden />
              <span className="truncate">{label(set)}</span>
            </HostLink>
          ) : (
            label(set)
          )}
        </li>
      ))}
      {uses.decks.map((deck) => (
        <li key={deck.id}>{inSlides(`/decks/${deck.id}`, deck.name, <Presentation className={icon} aria-hidden />)}</li>
      ))}
      {uses.quizzes.map((quiz) => (
        <li key={quiz.id}>{inSlides(`/quizzes/${quiz.id}`, quiz.name, <ListChecks className={icon} aria-hidden />)}</li>
      ))}
      {uses.events?.map((event) => (
        <li key={event.id} className="flex min-w-0 items-center gap-2 text-sm" data-testid="media-use-event">
          <CalendarDays className={icon} aria-hidden />
          <span className="truncate">{event.name}</span>
        </li>
      ))}
      {uses.others.sets ? <li className="text-sm text-muted-foreground">{t("media.detail.others", { count: uses.others.sets })}</li> : null}
    </ul>
  );
}

/** Asked first, louder when a set still to come shows it: that set keeps it. */
function RemoveDialog({ item, busy, error, onClose, onRemove }: { item: MediaDetail; busy: boolean; error: string | null; onClose: () => void; onRemove: () => void }) {
  const { t } = useTranslation();
  const label = useSetLabel();
  const { sets, decks, quizzes, others } = item.uses;
  const soon = sets.filter((set) => set.upcoming);
  const warned = soon.length + others.upcoming > 0;
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent data-testid="media-remove-dialog">
        <DialogHeader>
          <DialogTitle>{t("media.remove.title", { name: item.name })}</DialogTitle>
          <DialogDescription>{t("media.remove.bin", { count: MEDIA_BIN_DAYS })}</DialogDescription>
        </DialogHeader>
        {warned ? (
          <div role="alert" className="flex flex-col gap-1 rounded-md border border-warning/50 bg-warning/10 p-3 text-sm" data-testid="media-remove-soon">
            <p className="font-medium">{t("media.remove.soon")}</p>
            <ul className="list-disc pl-5">
              {soon.map((set) => (
                <li key={set.id}>{label(set)}</li>
              ))}
              {others.upcoming ? <li>{t("media.remove.soonOthers", { count: others.upcoming })}</li> : null}
            </ul>
          </div>
        ) : null}
        {sets.length + decks.length + quizzes.length + others.sets ? <p className="text-sm">{t("media.remove.stays")}</p> : null}
        {error ? <FieldError>{error}</FieldError> : null}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {t("media.remove.cancel")}
          </Button>
          <Button variant="destructive" disabled={busy} onClick={onRemove} data-testid="media-remove-confirm">
            {t(warned ? "media.remove.anyway" : "media.remove.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** How it's usually shown: a photo's crop and point of interest, the part of a video or a sound. */
function UseDialog({ item, busy, error, onClose, onSave }: { item: MediaDetail; busy: boolean; error: string | null; onClose: () => void; onSave: (use: MediaUse | null) => void }) {
  const { t } = useTranslation();
  const [use, setUse] = useState<MediaUse>(item.use ?? {});
  const [start, setStart] = useState(item.use?.start ? deckVideoTime(item.use.start, exact) : "");
  const [end, setEnd] = useState(item.use?.end ? deckVideoTime(item.use.end, exact) : "");
  const [from, to] = [deckReadVideoTime(start, exact), deckReadVideoTime(end, exact)];
  const wrong = from === null || to === null || (to !== undefined && to <= (from ?? 0));
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl" data-testid="media-use-dialog">
        <DialogHeader>
          <DialogTitle>{t(item.kind === "picture" ? "media.detail.changeCrop" : "media.detail.changePart")}</DialogTitle>
          <DialogDescription>{t("media.detail.usualHint")}</DialogDescription>
        </DialogHeader>
        {item.kind === "picture" ? (
          <PhotoCropper url={item.url!} name={item.name} use={use} onChange={setUse} onDone={() => onSave(use.crop || use.focus ? { ...(use.crop && { crop: use.crop }), ...(use.focus && { focus: use.focus }) } : null)} />
        ) : (
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!wrong) onSave(from || to ? { ...(from && { start: from }), ...(to && { end: to }) } : null);
            }}
          >
            {item.url ? <Trimmer sound={item.kind === "sound"} url={item.url} from={from ?? 0} to={to ?? null} onFrom={(at) => setStart(deckVideoTime(at, exact))} onTo={(at) => setEnd(deckVideoTime(at, exact))} /> : null}
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("sets.media.start")}>
                <Input value={start} placeholder="0:00" onChange={(event) => setStart(event.target.value)} data-testid="media-start" />
              </Field>
              <Field label={t("sets.media.end")}>
                <Input value={end} placeholder={item.seconds ? deckVideoTime(item.seconds) : ""} onChange={(event) => setEnd(event.target.value)} data-testid="media-end" />
              </Field>
            </div>
            {wrong ? <FieldError>{t("sets.media.wrongTimes")}</FieldError> : null}
            <Button type="submit" className="self-end" disabled={busy || wrong} data-testid="media-save-part">
              {t("media.detail.savePart")}
            </Button>
          </form>
        )}
        {error ? <FieldError>{error}</FieldError> : null}
      </DialogContent>
    </Dialog>
  );
}
