import {
  deckReadVideoTime,
  deckVideoTime,
  deckYouTubeLink,
  deckYouTubePicture,
  SET_PHOTOS_MAX,
  type SetlistDetail,
  type SetlistItem,
  type SetMediaInput,
} from "@oneverse/core";
import { ChevronLeft, ChevronRight, Film, Images, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { droppedFiles } from "@oneverse/ui/lib/dropped-files";
import { cn } from "@oneverse/ui/lib/utils";
import { usePlanning } from "../host";
import { PHOTO_ACCEPT, photoFile } from "../photo-file";
import { VIDEO_ACCEPT, videoFile, videoLength } from "../video-file";

/** How long a photo stays, to pick from (seconds). */
const PHOTO_SECONDS = [3, 5, 8, 10, 15, 20, 30, 60];

export type SetMediaKind = "photos" | "video";
export const SET_MEDIA_ICONS = { photos: Images, video: Film } as const;

interface SetMediaFormProps {
  set: Pick<SetlistDetail, "id">;
  kind: SetMediaKind;
  /** The item to change; left out, a new one, in `segmentId`. */
  item?: SetlistItem;
  segmentId?: string;
  /** The set as it now is, the item's name, and what of it couldn't be sent. */
  onSaved: (set: SetlistDetail, name: string, problem?: string) => void;
}

/** A photo of the list: one the item has (`slideId`), or one to send (`file`). */
interface Photo {
  key: string;
  slideId?: string;
  file?: File;
  name: string;
  url: string;
}

/**
 * A set's own photos or video (issue #906), in Add to the set and in the
 * dialog that changes them: several photos make one item, shown one after
 * the other; a video is a file or a YouTube link.
 */
export function SetMediaForm(props: SetMediaFormProps) {
  return props.kind === "photos" ? <PhotosForm {...props} /> : <VideoForm {...props} />;
}

export function SetMediaDialog({ open, onOpenChange, ...form }: Omit<SetMediaFormProps, "kind"> & { item: SetlistItem; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  const kind = form.item.deck?.media?.kind;
  if (!kind) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl" data-testid="set-media-dialog">
        <DialogHeader>
          <DialogTitle>{t(kind === "photos" ? "sets.media.editPhotos" : "sets.media.editVideo")}</DialogTitle>
          <DialogDescription>{t(kind === "photos" ? "sets.media.photosHint" : "sets.media.videoHint")}</DialogDescription>
        </DialogHeader>
        <SetMediaForm
          {...form}
          kind={kind}
          onSaved={(set, name, problem) => {
            form.onSaved(set, name, problem);
            if (!problem) onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Makes a new item for `shown`, its files still to send: its id. */
function useNewItem({ set, segmentId }: Pick<SetMediaFormProps, "set" | "segmentId">) {
  const { api } = usePlanning();
  return async (name: string, shown: SetMediaInput) => {
    const before = new Set((await api.getSetlist(set.id)).items.map((item) => item.id));
    const changed = await api.addSetlistItem(set.id, { media: { name, shown }, ...(segmentId && { segmentId }) });
    return changed.items.find((item) => !before.has(item.id) && item.deck?.media)!.id;
  };
}

function PhotosForm({ set, item, segmentId, onSaved }: SetMediaFormProps) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const newItem = useNewItem({ set, segmentId });
  const was = item?.deck?.media?.kind === "photos" ? item.deck.media : null;
  const [name, setName] = useState(item?.deck?.name ?? "");
  const [seconds, setSeconds] = useState<number | null>(was ? was.seconds : 8);
  const [loop, setLoop] = useState(was?.loop ?? false);
  const [fit, setFit] = useState(was?.fit ?? "contain");
  const [photos, setPhotos] = useState<Photo[] | null>(item ? null : []);
  /** Files being read, a HEIC made a JPEG: how many are left. */
  const [reading, setReading] = useState(0);
  const [sending, setSending] = useState<{ done: number; of: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dragged = useRef<string | null>(null);
  const addresses = useRef<string[]>([]);
  useEffect(() => () => addresses.current.forEach((url) => URL.revokeObjectURL(url)), []);

  /** The item's photos, as its slides have them, and the ids they had when read. */
  const had = useRef<string[]>([]);
  const stored = async (itemId: string): Promise<(Photo & { slideId: string })[]> => {
    const deck = (await api.getSetlistSong(set.id, itemId)).deck;
    return (deck?.document.slides ?? []).map((slide) => ({ key: slide.id, slideId: slide.id, name: slide.name ?? "", url: deck!.files.find((file) => file.id === slide.background.file)?.url ?? "" }));
  };
  const itemId = item?.id;
  useEffect(() => {
    if (!itemId) return;
    let live = true;
    stored(itemId).then(
      (found) => {
        if (!live) return;
        had.current = found.map((photo) => photo.slideId);
        setPhotos((now) => [...found, ...(now ?? [])]);
      },
      (err: unknown) => live && setError(messageOf(err)),
    );
    return () => {
      live = false;
    };
  }, [itemId]);

  const add = async (files: File[]) => {
    setError(null);
    setReading((left) => left + files.length);
    const refused: string[] = [];
    // One after the other: a photo from a phone takes a lot of memory to convert.
    for (const file of files) {
      const read = await photoFile(file).catch(() => null);
      if (read) {
        const url = URL.createObjectURL(read);
        addresses.current.push(url);
        setPhotos((now) => [...(now ?? []), { key: url, file: read, name: file.name, url }]);
      } else refused.push(file.name);
      setReading((left) => left - 1);
    }
    if (refused.length) setError(t("sets.media.notPhotos", { names: refused.join(", ") }));
  };

  const all = photos ?? [];
  const move = (key: string, to: number) =>
    setPhotos((now) => {
      const next = [...(now ?? [])];
      const from = next.findIndex((one) => one.key === key);
      if (from < 0 || to < 0 || to >= next.length) return now;
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });

  const save = async () => {
    setError(null);
    const called = name.trim() || t("sets.media.photosName");
    const shown = { kind: "photos", seconds, loop, fit } as const;
    const files = all.filter((photo) => photo.file);
    const failed = new Map<Photo, string>();
    /** Sent one after the other: they're added in this order. */
    const send = async (to: string) => {
      let changed: SetlistDetail | null = null;
      for (const [index, photo] of files.entries()) {
        setSending({ done: index, of: files.length });
        try {
          changed = await api.uploadSetMedia(set.id, to, photo.file!, photo.file!.name);
        } catch (err) {
          failed.set(photo, messageOf(err));
        }
      }
      return changed;
    };
    const problem = () => (failed.size ? t("sets.media.someFailed", { names: [...failed.keys()].map((photo) => photo.name).join(", "), reason: [...failed.values()][0] }) : undefined);
    setSending({ done: 0, of: files.length });
    try {
      if (!itemId) {
        const made = await newItem(called, shown);
        const changed = await send(made);
        if (changed) return onSaved(changed, called, problem());
        // Nothing got there: no empty item left behind.
        await api.removeSetlistItem(set.id, made);
        throw new Error([...failed.values()][0]);
      }
      await send(itemId);
      // The new ones are its last slides: put where they are in the list.
      const sent = files.length ? (await stored(itemId)).map((photo) => photo.slideId).filter((id) => !had.current.includes(id)) : [];
      const placed = files.filter((photo) => !failed.has(photo));
      const order = all.flatMap((photo) => photo.slideId ?? sent[placed.indexOf(photo)] ?? []);
      const changed = await api.updateSetlistItem(set.id, itemId, { media: { name: called, shown, order, removed: had.current.filter((id) => !order.includes(id)) } });
      if (failed.size) {
        const now = await stored(itemId);
        had.current = now.map((photo) => photo.slideId);
        setPhotos([...now, ...failed.keys()]);
        setError(problem()!);
      }
      onSaved(changed, called, problem());
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSending(null);
    }
  };

  const choices = [...PHOTO_SECONDS, ...(seconds && !PHOTO_SECONDS.includes(seconds) ? [seconds] : [])].sort((a, b) => a - b);
  return (
    <MediaForm busy={!!sending} disabled={!all.length || reading > 0 || all.length > SET_PHOTOS_MAX} editing={!!item} error={error} onSubmit={() => void save()} status={sending?.of ? t("sets.media.sending", { done: sending.done + 1, count: sending.of }) : null}>
      <DropZone accept={PHOTO_ACCEPT} multiple label={t("sets.media.choosePhotos")} hint={t("sets.media.photoKinds")} onFiles={(files) => void add(files)} testId="set-media-photos" />
      {reading > 0 ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-4" />
          {t("sets.media.reading", { count: reading })}
        </p>
      ) : null}
      {all.length > SET_PHOTOS_MAX ? <FieldError>{t("sets.media.tooMany", { count: SET_PHOTOS_MAX })}</FieldError> : null}
      {all.length > 0 ? (
        <ol className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2" aria-label={t("sets.media.order")} data-testid="set-media-list">
          {all.map((photo, index) => (
            <li
              key={photo.key}
              className="group/photo relative overflow-hidden rounded-md border bg-black"
              draggable
              onDragStart={(event) => {
                dragged.current = photo.key;
                event.dataTransfer.effectAllowed = "move";
              }}
              onDragEnd={() => (dragged.current = null)}
              onDragOver={(event) => {
                if (!dragged.current) return;
                event.preventDefault();
                if (dragged.current !== photo.key) move(dragged.current, index);
              }}
              data-testid="set-media-photo"
              data-name={photo.name}
            >
              <img src={photo.url} alt={photo.name} draggable={false} className={cn("aspect-video w-full", fit === "cover" ? "object-cover" : "object-contain")} />
              <Button type="button" variant="secondary" size="icon" className="absolute top-1 right-1 size-7" aria-label={t("sets.media.removePhoto", { number: index + 1 })} onClick={() => setPhotos((now) => (now ?? []).filter((one) => one.key !== photo.key))} data-testid="set-media-remove">
                <X />
              </Button>
              <div className="flex items-center justify-between bg-card px-1 text-xs tabular-nums">
                <Button type="button" variant="ghost" size="icon" className="size-7" disabled={index === 0} aria-label={t("sets.media.earlier", { number: index + 1 })} onClick={() => move(photo.key, index - 1)} data-testid="set-media-earlier">
                  <ChevronLeft />
                </Button>
                {index + 1}
                <Button type="button" variant="ghost" size="icon" className="size-7" disabled={index === all.length - 1} aria-label={t("sets.media.later", { number: index + 1 })} onClick={() => move(photo.key, index + 1)} data-testid="set-media-later">
                  <ChevronRight />
                </Button>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      <NameField value={name} onChange={setName} placeholder={t("sets.media.photosName")} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("sets.media.eachPhoto")}>
          <NativeSelect value={seconds ?? ""} onChange={(event) => setSeconds(event.target.value ? Number(event.target.value) : null)} data-testid="set-media-seconds">
            <option value="">{t("sets.media.byHand")}</option>
            {choices.map((one) => (
              <option key={one} value={one}>
                {t("sets.media.seconds", { count: one })}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <FitField value={fit} onChange={setFit} />
      </div>
      {seconds ? <Check checked={loop} onChange={setLoop} label={t("sets.media.loopPhotos")} testId="set-media-loop" /> : null}
    </MediaForm>
  );
}

function VideoForm({ set, item, segmentId, onSaved }: SetMediaFormProps) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const newItem = useNewItem({ set, segmentId });
  const was = item?.deck?.media?.kind === "video" ? item.deck.media : null;
  const [name, setName] = useState(item?.deck?.name ?? "");
  const [link, setLink] = useState(was?.youtube ? `https://youtu.be/${was.youtube}` : "");
  /** A file chosen now; its length null when this browser can't play it. */
  const [chosen, setChosen] = useState<{ file: File; length: number | null } | null>(null);
  const [start, setStart] = useState(was?.start ? deckVideoTime(was.start) : "");
  const [end, setEnd] = useState(was?.end ? deckVideoTime(was.end) : "");
  const [sound, setSound] = useState(!was?.muted);
  const [loop, setLoop] = useState(was?.loop ?? false);
  const [fit, setFit] = useState(was?.fit ?? "contain");
  const [reading, setReading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const youtube = link.trim() ? deckYouTubeLink(link) : null;
  /** The file the item has already, kept unless another is chosen or a link pasted. */
  const keeps = !!was && !was.youtube && !link.trim() && !chosen;
  const from = deckReadVideoTime(start);
  const to = deckReadVideoTime(end);
  const wrongTimes = from === null || to === null || (to !== undefined && to <= (from ?? 0));

  /** Its name when none is typed. */
  const unnamed = chosen?.file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 120) || t(youtube ? "sets.media.youtubeName" : "sets.media.videoName");

  const choose = async ([file]: File[]) => {
    if (!file) return;
    setError(null);
    const video = videoFile(file);
    if (!video) return setError(t("sets.media.notVideo", { name: file.name }));
    setReading(true);
    setChosen({ file: video, length: await videoLength(video) });
    setReading(false);
    setLink("");
  };
  const paste = (text: string) => {
    setLink(text);
    setChosen(null);
    // Shared "at 1:05": it starts there.
    const read = deckYouTubeLink(text);
    if (read?.start) setStart(deckVideoTime(read.start));
  };

  const save = async () => {
    setError(null);
    setSending(true);
    const called = name.trim() || unnamed;
    const duration = chosen ? chosen.length : keeps ? was.duration : null;
    const shown: SetMediaInput = { kind: "video", ...(youtube && { youtube: youtube.video }), fit, loop, muted: !sound, ...(from && { start: from }), ...(to && { end: to }), ...(duration && { duration }) };
    try {
      if (item) {
        if (chosen) await api.uploadSetMedia(set.id, item.id, chosen.file, chosen.file.name);
        return onSaved(await api.updateSetlistItem(set.id, item.id, { media: { name: called, shown } }), called);
      }
      const made = await newItem(called, shown);
      try {
        onSaved(chosen ? await api.uploadSetMedia(set.id, made, chosen.file, chosen.file.name) : await api.getSetlist(set.id), called);
      } catch (err) {
        await api.removeSetlistItem(set.id, made);
        throw err;
      }
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <MediaForm busy={sending} disabled={reading || wrongTimes || !(youtube || chosen || keeps)} editing={!!item} error={error} onSubmit={() => void save()} status={sending && chosen ? t("sets.media.sendingVideo") : null}>
      <DropZone accept={VIDEO_ACCEPT} label={t(chosen || keeps ? "sets.media.otherVideo" : "sets.media.chooseVideo")} hint={t("sets.media.videoKinds")} onFiles={(files) => void choose(files)} testId="set-media-video" />
      {reading ? <Spinner className="size-4" /> : null}
      {chosen ? (
        <p className="flex min-w-0 items-center gap-2 text-sm" data-testid="set-media-file">
          <Film className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="truncate">{chosen.file.name}</span>
          {chosen.length ? <span className="shrink-0 text-muted-foreground tabular-nums">{deckVideoTime(chosen.length)}</span> : null}
        </p>
      ) : null}
      {chosen && chosen.length === null ? (
        <p role="alert" className="text-sm text-warning" data-testid="set-media-unplayable">
          {t("sets.media.unplayable")}
        </p>
      ) : null}
      <Field label={t("sets.media.youtube")}>
        <Input value={link} placeholder="https://www.youtube.com/watch?v=…" onChange={(event) => paste(event.target.value)} data-testid="set-media-youtube" />
      </Field>
      {link.trim() && !youtube ? <FieldError>{t("sets.media.notYouTube")}</FieldError> : null}
      {youtube ? (
        <div className="flex items-center gap-3">
          <img src={deckYouTubePicture(youtube.video)} alt="" className="aspect-video w-32 shrink-0 rounded-md bg-muted object-cover" data-testid="set-media-youtube-picture" />
          <p className="text-xs text-muted-foreground">{t("sets.media.youtubeHint")}</p>
        </div>
      ) : null}
      <NameField value={name} onChange={setName} placeholder={unnamed} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("sets.media.start")}>
          <Input value={start} placeholder="0:00" onChange={(event) => setStart(event.target.value)} data-testid="set-media-start" />
        </Field>
        <Field label={t("sets.media.end")}>
          <Input value={end} placeholder={chosen?.length ? deckVideoTime(chosen.length) : was?.duration && keeps ? deckVideoTime(was.duration) : ""} onChange={(event) => setEnd(event.target.value)} data-testid="set-media-end" />
        </Field>
        {youtube ? null : <FitField value={fit} onChange={setFit} />}
      </div>
      {wrongTimes ? <FieldError>{t("sets.media.wrongTimes")}</FieldError> : null}
      <Check checked={sound} onChange={setSound} label={t("sets.media.sound")} testId="set-media-sound" />
      <Check checked={loop} onChange={setLoop} label={t("sets.media.loopVideo")} testId="set-media-loop" />
    </MediaForm>
  );
}

function MediaForm({ busy, disabled, editing, error, status, onSubmit, children }: { busy: boolean; disabled: boolean; editing: boolean; error: string | null; status: string | null; onSubmit: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && !disabled) onSubmit();
      }}
      data-testid="set-media-form"
    >
      {children}
      {error ? <FieldError data-testid="set-media-error">{error}</FieldError> : null}
      <div className="flex items-center justify-end gap-3">
        {status ? (
          <p role="status" className="text-sm text-muted-foreground tabular-nums" data-testid="set-media-sending">
            {status}
          </p>
        ) : null}
        <Button type="submit" disabled={busy || disabled} data-testid="set-media-save">
          {busy ? <Spinner /> : null}
          {t(editing ? "sets.media.save" : "sets.add")}
        </Button>
      </div>
    </form>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      {children}
    </label>
  );
}

function NameField({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  const { t } = useTranslation();
  return (
    <Field label={t("sets.media.name")}>
      <Input value={value} maxLength={120} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} data-testid="set-media-name" />
    </Field>
  );
}

function FitField({ value, onChange }: { value: "contain" | "cover"; onChange: (value: "contain" | "cover") => void }) {
  const { t } = useTranslation();
  return (
    <Field label={t("sets.media.fit")}>
      <NativeSelect value={value} onChange={(event) => onChange(event.target.value as "contain" | "cover")} data-testid="set-media-fit">
        <option value="contain">{t("sets.media.whole")}</option>
        <option value="cover">{t("sets.media.fill")}</option>
      </NativeSelect>
    </Field>
  );
}

function Check({ checked, onChange, label, testId }: { checked: boolean; onChange: (checked: boolean) => void; label: string; testId: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-primary" checked={checked} onChange={(event) => onChange(event.target.checked)} data-testid={testId} />
      {label}
    </label>
  );
}

/** Files chosen with a click, or dropped. */
function DropZone({ accept, multiple, label, hint, onFiles, testId }: { accept: string; multiple?: boolean; label: string; hint: string; onFiles: (files: File[]) => void; testId: string }) {
  const [over, setOver] = useState(false);
  return (
    <label
      className={cn("flex cursor-pointer flex-col items-center gap-1 rounded-md border border-dashed p-4 text-center has-focus-visible:ring-2 has-focus-visible:ring-ring", over && "border-primary bg-primary/5")}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        void droppedFiles(event.dataTransfer).then((files) => files.length && onFiles(files));
      }}
    >
      <span className="text-sm font-medium">{label}</span>
      <span className="text-xs text-muted-foreground">{hint}</span>
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        onChange={(event) => {
          onFiles([...(event.target.files ?? [])]);
          // The same file can be chosen again.
          event.target.value = "";
        }}
        data-testid={testId}
      />
    </label>
  );
}
