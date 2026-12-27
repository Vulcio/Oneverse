import type { MediaItem, SetlistDetail, SetlistItem, SetMediaInput } from "@oneverse/core";
import { Images, Scissors } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { droppedFiles } from "@oneverse/ui/lib/dropped-files";
import { cn } from "@oneverse/ui/lib/utils";
import { addCollectionToSet, newSetMediaItem } from "../collection-to-set";
import { usePlanning } from "../host";
import { MediaPicker } from "./media-picker";

export type SetMediaKind = "photos" | "video" | "audio";

export interface SetMediaFormProps {
  set: Pick<SetlistDetail, "id" | "teamId" | "teamName">;
  kind: SetMediaKind;
  /** The item to change; left out, a new one, in `segmentId`. */
  item?: SetlistItem;
  segmentId?: string;
  /** The set as it now is, the item's name, and what of it couldn't be sent. */
  onSaved: (set: SetlistDetail, name: string, problem?: string) => void;
}

export const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Makes a new item for `shown`, its files still to send: its id. */
export function useNewItem({ set, segmentId }: Pick<SetMediaFormProps, "set" | "segmentId">) {
  const { api } = usePlanning();
  return (name: string, shown: SetMediaInput) => newSetMediaItem(api, set.id, { name, shown }, segmentId);
}

/** A photo or a track of the list: one the item has (`slideId`), one to send (`file`), or one of Media's (`mediaId`, issue #910). */
export interface MediaEntry {
  key: string;
  slideId?: string;
  file?: File;
  mediaId?: string;
  name: string;
  /** A track's length, when this browser could read it. */
  seconds?: number | null;
}

/**
 * Saves a list of photos or tracks: the new ones sent one after the other,
 * so they're added in this order, then all of them put in the list's order
 * and shown as chosen; those that aren't from Media also kept there with `keep`. `had`: the slides the item had when it was read.
 */
export function useSaveList({ set, item, segmentId, onSaved }: Omit<SetMediaFormProps, "kind">) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const newItem = useNewItem({ set, segmentId });
  const [sending, setSending] = useState<{ done: number; of: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const keepInMedia = useKeepInMedia(set);
  const had = useRef<string[]>([]);
  const slidesOf = async (itemId: string) => ((await api.getSetlistSong(set.id, itemId)).deck?.document.slides ?? []).map((slide) => slide.id);

  /** `shown`: what's chosen, given each entry's slide (none before it's sent). Answers what couldn't be sent. */
  const save = async <T extends MediaEntry>(all: T[], name: string, shown: (slideOf: (entry: T) => string | undefined) => SetMediaInput, keep = false): Promise<T[]> => {
    setError(null);
    const files = all.filter((entry) => entry.file || entry.mediaId);
    const failed = new Map<T, string>();
    const problem = () => (failed.size ? t("sets.media.someFailed", { names: [...failed.keys()].map((entry) => entry.name).join(", "), reason: [...failed.values()][0] ?? "" }) : undefined);
    setSending({ done: 0, of: files.length });
    try {
      const itemId = item?.id ?? (await newItem(name, shown(() => undefined)));
      for (const [index, entry] of files.entries()) {
        setSending({ done: index, of: files.length });
        try {
          if (entry.file) await api.uploadSetMedia(set.id, itemId, entry.file, entry.file.name, { seconds: entry.seconds || undefined });
          else await api.addSetMediaFromMedia(set.id, itemId, { mediaIds: [entry.mediaId!] });
        } catch (err) {
          failed.set(entry, messageOf(err));
        }
      }
      if (!item && failed.size === files.length) {
        // Nothing got there: no empty item left behind.
        await api.removeSetlistItem(set.id, itemId);
        throw new Error([...failed.values()][0]);
      }
      // The new ones are its last slides: put where they are in the list.
      const sent = files.length ? (await slidesOf(itemId)).filter((id) => !had.current.includes(id)) : [];
      const placed = files.filter((entry) => !failed.has(entry));
      const slideOf = (entry: T) => entry.slideId ?? sent[placed.indexOf(entry)];
      const order = all.flatMap((entry) => slideOf(entry) ?? []);
      const changed = await api.updateSetlistItem(set.id, itemId, { media: { name, shown: shown(slideOf), order, removed: had.current.filter((id) => !order.includes(id)) } });
      had.current = order;
      if (failed.size) setError(problem()!);
      const notKept = keep ? await keepInMedia(itemId, all.flatMap((entry) => (entry.mediaId ? [] : (slideOf(entry) ?? [])))) : undefined;
      onSaved(changed, name, problem() ?? notKept);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSending(null);
    }
    return [...failed.keys()];
  };
  return { save, had, sending, error, setError, status: sending?.of ? t("sets.media.sending", { done: sending.done + 1, count: sending.of }) : null };
}

/** Keeps what a saved item shows in Media (issue #910): what went wrong, the item being in the set all the same. */
export function useKeepInMedia(set: Pick<SetlistDetail, "id">) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  return (itemId: string, slides?: string[]): Promise<string | undefined> =>
    slides?.length === 0
      ? Promise.resolve(undefined)
      : api.keepSetMedia(set.id, itemId, { slides }).then(
          () => undefined,
          (err: unknown) => t("media.keep.failed", { reason: messageOf(err) }),
        );
}

/** Kept in Media only when it's asked for: a team's set, in the team's; else in its owner's. */
export function KeepField({ set, checked, onChange }: { set: SetMediaFormProps["set"]; checked: boolean; onChange: (checked: boolean) => void }) {
  const { t } = useTranslation();
  return <Check checked={checked} onChange={onChange} label={set.teamName ? t("media.keep.inTeam", { team: set.teamName }) : t("media.keep.inMine")} testId="set-media-keep" />;
}

/** Picking from Media, in place of the form; `null` when it isn't being done. */
export function useFromMedia({ set, kind, multiple, onPick, collections, segmentId, onSaved }: { set: SetMediaFormProps["set"]; kind: "picture" | "video" | "sound"; multiple?: boolean; onPick: (items: MediaItem[]) => void; /** The collections offered too, each put in the set at once as a new item: `onSaved` is then told. */ collections?: "photos" | "sounds" } & Partial<Pick<SetMediaFormProps, "segmentId" | "onSaved">>) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [picking, setPicking] = useState(false);
  const pick = (items: MediaItem[]) => {
    onPick(items);
    setPicking(false);
  };
  return {
    picker: picking ? <MediaPicker api={api} kind={kind} teamId={set.teamId} multiple={multiple} onPick={pick} onBack={() => setPicking(false)} collections={collections} onCollection={async (collection) => {
      const changed = collections && (await addCollectionToSet(api, set.id, collection, [collections], segmentId));
      if (changed) onSaved?.(changed, collection.name);
    }} /> : null,
    button: (
      <Button type="button" variant="outline" className="self-start" onClick={() => setPicking(true)} data-testid="set-media-from">
        <Images />
        {t("media.picker.button")}
      </Button>
    ),
  };
}

/** `list` with the one at `key` moved to `to`; as it was when it can't go there. */
export function movedTo<T extends MediaEntry>(list: T[], key: string, to: number): T[] {
  const next = [...list];
  const from = next.findIndex((one) => one.key === key);
  if (from < 0 || to < 0 || to >= next.length) return list;
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function MediaForm({ busy, disabled, editing, error, status, onSubmit, children }: { busy: boolean; disabled: boolean; editing: boolean; error: string | null; status: string | null; onSubmit: () => void; children: ReactNode }) {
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

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      {children}
    </label>
  );
}

export function NameField({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  const { t } = useTranslation();
  return (
    <Field label={t("sets.media.name")}>
      <Input value={value} maxLength={120} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} data-testid="set-media-name" />
    </Field>
  );
}

export function FitField({ value, onChange }: { value: "contain" | "cover"; onChange: (value: "contain" | "cover") => void }) {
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

export function Check({ checked, onChange, label, testId }: { checked: boolean; onChange: (checked: boolean) => void; label: string; testId: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-primary" checked={checked} onChange={(event) => onChange(event.target.checked)} data-testid={testId} />
      {label}
    </label>
  );
}

/** Files chosen with a click, or dropped. */
export function DropZone({ accept, multiple, label, hint, onFiles, testId }: { accept: string; multiple?: boolean; label: string; hint: string; onFiles: (files: File[]) => void; testId: string }) {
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

/** The video or the track played here, to pick where it starts and stops while watching it; "Play the part" plays what the screens will. */
export function Trimmer({ sound = false, url, from, to, onFrom, onTo }: { sound?: boolean; url: string; from: number; to: number | null; onFrom: (at: number) => void; onTo: (at: number) => void }) {
  const { t } = useTranslation();
  const Player = sound ? "audio" : "video";
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  /** The part is being played: stopped at its end. */
  const part = useRef(false);
  const now = () => Math.round((ref.current?.currentTime ?? 0) * 10) / 10;
  return (
    <div className="flex flex-col gap-2" data-testid="set-media-trimmer">
      <Player
        ref={ref}
        src={url}
        controls
        preload="metadata"
        className={sound ? "w-full" : "max-h-64 w-full rounded-md bg-black"}
        {...(!sound && { playsInline: true })}
        onTimeUpdate={({ currentTarget }) => {
          if (!part.current || to === null || currentTarget.currentTime < to) return;
          part.current = false;
          currentTarget.pause();
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => onFrom(now())} data-testid="set-media-in">
          <Scissors />
          {t("sets.media.startHere")}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => onTo(now())} data-testid="set-media-out">
          <Scissors className="-scale-x-100" />
          {t("sets.media.stopHere")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            if (!ref.current) return;
            part.current = true;
            ref.current.currentTime = from;
            void ref.current.play().catch(() => undefined);
          }}
          data-testid="set-media-play-part"
        >
          {t("sets.media.playPart")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("sets.media.partHint")}</p>
    </div>
  );
}
