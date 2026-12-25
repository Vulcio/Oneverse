import { deckReadVideoTime, deckVideoTime, SET_TRACKS_MAX } from "@oneverse/core";
import { ChevronDown, ChevronUp, Scissors, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Spinner } from "@oneverse/ui/components/spinner";
import { AUDIO_ACCEPT, audioFile, audioLength } from "../audio-file";
import { usePlanning } from "../host";
import { Check, DropZone, Field, KeepField, MediaForm, messageOf, movedTo, NameField, Trimmer, useFromMedia, useSaveList, type MediaEntry, type SetMediaFormProps } from "./set-media-fields";

/** `seconds`: its file's whole length; `start` and `end`, the part of it played, as typed. */
interface Track extends MediaEntry {
  url: string;
  start: string;
  end: string;
}

const exact = { exact: true };
/** What's typed for the part of a track; null when it isn't one. */
function partOf({ start, end }: Pick<Track, "start" | "end">): { start?: number; end?: number } | null {
  const [from, to] = [deckReadVideoTime(start, exact), deckReadVideoTime(end, exact)];
  if (from === null || to === null || (to !== undefined && to <= (from ?? 0))) return null;
  return { ...(from && { start: from }), ...(to && { end: to }) };
}
const lasts = (track: Track) => {
  const part = partOf(track);
  const end = Math.min(part?.end ?? Infinity, track.seconds || Infinity);
  return Number.isFinite(end) ? Math.max(0, end - (part?.start ?? 0)) : null;
};

/** A set's own audio (issue #909): a track, or several played one after the other. */
export function AudioForm({ set, item, segmentId, onSaved }: SetMediaFormProps) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const { save, had, sending, error, setError, status } = useSaveList({ set, item, segmentId, onSaved });
  const was = item?.deck?.media?.kind === "audio" ? item.deck.media : null;
  const [name, setName] = useState(item?.deck?.name ?? "");
  const [loop, setLoop] = useState(was?.loop ?? false);
  const [title, setTitle] = useState(was?.title ?? false);
  const [tracks, setTracks] = useState<Track[] | null>(item ? null : []);
  const [reading, setReading] = useState(0);
  /** The track whose part is being picked. */
  const [trimming, setTrimming] = useState<string | null>(null);
  const [keep, setKeep] = useState(false);
  const fromMedia = useFromMedia({
    set,
    kind: "sound",
    multiple: true,
    ...(!item && !tracks?.length && { collections: "sounds", segmentId, onSaved }),
    onPick: (items) => setTracks((now) => [...(now ?? []), ...items.map((one) => ({ key: crypto.randomUUID(), mediaId: one.id, name: one.name, seconds: one.seconds, url: one.url ?? "", start: one.use?.start ? deckVideoTime(one.use.start, exact) : "", end: one.use?.end ? deckVideoTime(one.use.end, exact) : "" }))]),
  });
  const addresses = useRef<string[]>([]);
  useEffect(() => () => addresses.current.forEach((url) => URL.revokeObjectURL(url)), []);
  const itemId = item?.id;
  const read = async (id: string) => {
    const deck = (await api.getSetlistSong(set.id, id)).deck;
    const parts = deck?.media?.kind === "audio" ? deck.media.tracks : undefined;
    const slides = deck?.document.slides ?? [];
    had.current = slides.map((slide) => slide.id);
    return slides.map((slide): Track => {
      const part = parts?.[slide.id];
      const sound = slide.elements.find((element) => element.kind === "sound");
      return { key: slide.id, slideId: slide.id, name: slide.name ?? "", seconds: part?.duration ?? slide.seconds, url: deck!.files.find((file) => file.id === sound?.file)?.url ?? "", start: part?.start ? deckVideoTime(part.start, exact) : "", end: part?.end ? deckVideoTime(part.end, exact) : "" };
    });
  };
  useEffect(() => {
    if (!itemId) return;
    let live = true;
    read(itemId).then(
      (found) => live && setTracks((now) => [...found, ...(now ?? [])]),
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
    for (const file of files) {
      const sound = audioFile(file);
      if (sound) {
        const seconds = await audioLength(sound);
        const url = URL.createObjectURL(sound);
        addresses.current.push(url);
        setTracks((now) => [...(now ?? []), { key: url, file: sound, name: file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 120), seconds, url, start: "", end: "" }]);
      } else refused.push(file.name);
      setReading((left) => left - 1);
    }
    if (refused.length) setError(t("sets.media.notAudio", { names: refused.join(", ") }));
  };

  const all = tracks ?? [];
  const change = (key: string, to: Partial<Track>) => setTracks((now) => (now ?? []).map((one) => (one.key === key ? { ...one, ...to } : one)));
  const move = (key: string, to: number) => setTracks((now) => movedTo(now ?? [], key, to));
  const unplayable = all.filter((track) => track.file && track.seconds === null);
  const length = all.reduce((sum, track) => sum + (lasts(track) ?? 0), 0);
  const wrong = all.some((track) => !partOf(track));
  const unnamed = all.length === 1 && all[0]!.name.trim() ? all[0]!.name.trim() : t("sets.media.audioName");

  const submit = async () => {
    const failed = await save(all, name.trim() || unnamed, (slideOf) => ({
      kind: "audio",
      loop,
      title,
      tracks: Object.fromEntries(all.flatMap((track) => (slideOf(track) ? [[slideOf(track)!, { ...(track.name.trim() && { name: track.name.trim() }), ...partOf(track), ...(track.seconds && { duration: track.seconds }) }]] : []))),
    }), keep);
    if (failed.length && itemId) setTracks([...(await read(itemId)), ...failed]);
  };

  if (fromMedia.picker) return fromMedia.picker;
  return (
    <MediaForm busy={!!sending} disabled={!all.length || reading > 0 || all.length > SET_TRACKS_MAX || wrong} editing={!!item} error={error} onSubmit={() => void submit()} status={status}>
      <DropZone accept={AUDIO_ACCEPT} multiple label={t("sets.media.chooseAudio")} hint={t("sets.media.audioKinds")} onFiles={(files) => void add(files)} testId="set-media-audio" />
      {fromMedia.button}
      {reading > 0 ? <Spinner className="size-4" /> : null}
      {all.length > SET_TRACKS_MAX ? <FieldError>{t("sets.media.tooManyTracks", { count: SET_TRACKS_MAX })}</FieldError> : null}
      {all.length > 0 ? (
        <ol className="flex flex-col divide-y rounded-md border" aria-label={t("sets.media.trackOrder")} data-testid="set-media-tracks">
          {all.map((track, index) => (
            <li key={track.key} className="flex flex-wrap items-center gap-1 p-1 pl-2 text-sm" data-testid="set-media-track" data-name={track.name}>
              <span className="w-5 shrink-0 text-muted-foreground tabular-nums">{index + 1}</span>
              <Input className="h-8 min-w-0 flex-1" value={track.name} maxLength={120} aria-label={t("sets.media.trackName", { number: index + 1 })} onChange={(event) => change(track.key, { name: event.target.value })} data-testid="set-media-track-name" />
              <span className="shrink-0 px-1 text-xs text-muted-foreground tabular-nums">{lasts(track) ? deckVideoTime(lasts(track)!) : null}</span>
              <Button type="button" variant={track.start || track.end ? "default" : "ghost"} size="icon" className="size-8" aria-label={t("sets.media.trackPart", { number: index + 1 })} title={t("sets.media.trackPart", { number: index + 1 })} aria-expanded={trimming === track.key} onClick={() => setTrimming((now) => (now === track.key ? null : track.key))} data-testid="set-media-trim">
                <Scissors />
              </Button>
              <Button type="button" variant="ghost" size="icon" className="size-8" disabled={index === 0} aria-label={t("sets.media.trackEarlier", { number: index + 1 })} onClick={() => move(track.key, index - 1)} data-testid="set-media-earlier">
                <ChevronUp />
              </Button>
              <Button type="button" variant="ghost" size="icon" className="size-8" disabled={index === all.length - 1} aria-label={t("sets.media.trackLater", { number: index + 1 })} onClick={() => move(track.key, index + 1)} data-testid="set-media-later">
                <ChevronDown />
              </Button>
              <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={t("sets.media.removeTrack", { number: index + 1 })} onClick={() => setTracks((now) => (now ?? []).filter((one) => one.key !== track.key))} data-testid="set-media-remove">
                <X />
              </Button>
              {trimming === track.key ? (
                <div className="flex w-full flex-col gap-2 p-2">
                  {track.url && track.seconds !== null ? <Trimmer sound url={track.url} from={partOf(track)?.start ?? 0} to={partOf(track)?.end ?? null} onFrom={(at) => change(track.key, { start: deckVideoTime(at, exact) })} onTo={(at) => change(track.key, { end: deckVideoTime(at, exact) })} /> : null}
                  <div className="grid grid-cols-2 gap-3">
                    <Field label={t("sets.media.start")}>
                      <Input value={track.start} placeholder="0:00" onChange={(event) => change(track.key, { start: event.target.value })} data-testid="set-media-start" />
                    </Field>
                    <Field label={t("sets.media.end")}>
                      <Input value={track.end} placeholder={track.seconds ? deckVideoTime(track.seconds) : ""} onChange={(event) => change(track.key, { end: event.target.value })} data-testid="set-media-end" />
                    </Field>
                  </div>
                </div>
              ) : null}
              {partOf(track) ? null : <FieldError className="w-full px-2">{t("sets.media.wrongTimes")}</FieldError>}
            </li>
          ))}
        </ol>
      ) : null}
      {all.length > 1 && length > 0 ? <p className="text-xs text-muted-foreground tabular-nums">{t("sets.media.inAll", { time: deckVideoTime(length) })}</p> : null}
      {unplayable.length ? (
        <p role="alert" className="text-sm text-warning" data-testid="set-media-unplayable">
          {t("sets.media.unplayableAudio", { names: unplayable.map((track) => track.name).join(", ") })}
        </p>
      ) : null}
      <NameField value={name} onChange={setName} placeholder={unnamed} />
      <Check checked={loop} onChange={setLoop} label={t("sets.media.loopAudio")} testId="set-media-loop" />
      <Check checked={title} onChange={setTitle} label={t("sets.media.showTitle")} testId="set-media-title" />
      {all.some((track) => !track.mediaId) ? <KeepField set={set} checked={keep} onChange={setKeep} /> : null}
    </MediaForm>
  );
}
