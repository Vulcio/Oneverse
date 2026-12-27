import { deckReadVideoTime, deckVideoTime, deckYouTubeLink, deckYouTubePicture, setVideoTracks, type MediaItem, type SetlistDetail, type SetlistItem, type SetMediaInput } from "@oneverse/core";
import { AudioLines, Film, Images } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Spinner } from "@oneverse/ui/components/spinner";
import { usePlanning } from "../host";
import { VIDEO_ACCEPT, videoFile, videoLength } from "../video-file";
import { AudioForm } from "./set-audio";
import { Check, DropZone, Field, FitField, KeepField, MediaForm, messageOf, NameField, Trimmer, useFromMedia, useKeepInMedia, useNewItem, type SetMediaFormProps, type SetMediaKind } from "./set-media-fields";
import { CollectionChangesNotice, useCollectionChanges } from "./set-collection-changes";
import { PhotosForm } from "./set-photos";
import { keptTracks, NO_TRACKS, readVideoTracks, tracksToKeep, type VideoTrackEntries } from "../video-tracks";
import { VideoTracksField } from "./set-video-tracks";

export type { SetMediaKind } from "./set-media-fields";
export const SET_MEDIA_ICONS = { photos: Images, video: Film, audio: AudioLines } as const;

const FORMS = { photos: PhotosForm, video: VideoForm, audio: AudioForm } as const;
/** Each kind's words, spelled out for the check that every text is used. */
const WORDS = {
  photos: { title: "sets.media.editPhotos", hint: "sets.media.photosHint" },
  video: { title: "sets.media.editVideo", hint: "sets.media.videoHint" },
  audio: { title: "sets.media.editAudio", hint: "sets.media.audioHint" },
} as const satisfies Record<SetMediaKind, unknown>;

/**
 * A set's own photos, video or audio (issues #906, #909), in Add to the set
 * and in the dialog that changes them: several photos make one item, shown
 * one after the other, and so do several tracks; a video is a file or a
 * YouTube link.
 */
export function SetMediaForm(props: SetMediaFormProps) {
  const Form = FORMS[props.kind];
  return <Form {...props} />;
}

export function SetMediaDialog({ open, onOpenChange, ...form }: Omit<SetMediaFormProps, "kind"> & { item: SetlistItem; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  const kind = form.item.deck?.media?.kind;
  const changes = useCollectionChanges(form.set.id, form.item.id, open && !!kind);
  if (!kind) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl" data-testid="set-media-dialog">
        <DialogHeader>
          <DialogTitle>{t(WORDS[kind].title)}</DialogTitle>
          <DialogDescription>{t(WORDS[kind].hint)}</DialogDescription>
        </DialogHeader>
        {/* Taken here, the form would show what it was. */}
        {changes ? (
          <CollectionChangesNotice
            setId={form.set.id}
            itemId={form.item.id}
            changes={changes}
            onChanged={(set) => {
              form.onSaved(set, form.item.deck!.name);
              onOpenChange(false);
            }}
          />
        ) : null}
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

function VideoForm({ set, item, segmentId, onSaved }: SetMediaFormProps) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const newItem = useNewItem({ set, segmentId });
  const was = item?.deck?.media?.kind === "video" ? item.deck.media : null;
  const [name, setName] = useState(item?.deck?.name ?? "");
  const [link, setLink] = useState(was?.youtube ? `https://youtu.be/${was.youtube}` : "");
  /** A file chosen now; its length null when this browser can't play it. */
  const [chosen, setChosen] = useState<{ file: File; length: number | null } | null>(null);
  /** One of Media's, chosen now (issue #910). */
  const [taken, setTaken] = useState<MediaItem | null>(null);
  /** What it's heard in and its subtitles (issue #996). */
  const [tracks, setTracks] = useState<VideoTrackEntries>(NO_TRACKS);
  const [keep, setKeep] = useState(false);
  const keepInMedia = useKeepInMedia(set);
  const [start, setStart] = useState(was?.start ? deckVideoTime(was.start, { exact: true }) : "");
  const [end, setEnd] = useState(was?.end ? deckVideoTime(was.end, { exact: true }) : "");
  const [sound, setSound] = useState(!was?.muted);
  const [loop, setLoop] = useState(was?.loop ?? false);
  const [fit, setFit] = useState(was?.fit ?? "contain");
  const [reading, setReading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const youtube = link.trim() ? deckYouTubeLink(link) : null;
  /** The file the item has already, kept unless another is chosen or a link pasted. */
  const keeps = !!was && !was.youtube && !link.trim() && !chosen && !taken;
  /** What's played here to pick its in and out points: the file chosen, or the one the item has. */
  const [kept, setKept] = useState<string | null>(null);
  const itemId = item?.id;
  useEffect(() => {
    if (!itemId || !was || was.youtube) return;
    let live = true;
    api.getSetlistSong(set.id, itemId).then(
      ({ deck }) => {
        if (!live || !deck) return;
        setKept(deck.files.find((file) => file.kind === "video")?.url ?? null);
        const has = setVideoTracks(deck.document);
        // Unless another video was chosen while it was read.
        if (has) setTracks((now) => (now === NO_TRACKS ? keptTracks(has) : now));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [itemId]);
  // A MOV played as the MP4 it's served as.
  const picked = useMemo(() => (chosen?.length ? URL.createObjectURL(chosen.file.type === "video/webm" ? chosen.file : new Blob([chosen.file], { type: "video/mp4" })) : null), [chosen]);
  useEffect(() => () => void (picked && URL.revokeObjectURL(picked)), [picked]);
  const film = picked ?? taken?.url ?? (keeps ? kept : null);
  const from = deckReadVideoTime(start, { exact: true });
  const to = deckReadVideoTime(end, { exact: true });
  const wrongTimes = from === null || to === null || (to !== undefined && to <= (from ?? 0));

  /** Its name when none is typed. */
  const unnamed = (taken?.name ?? chosen?.file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 120)) || t(youtube ? "sets.media.youtubeName" : "sets.media.videoName");

  const choose = async ([file]: File[]) => {
    if (!file) return;
    setError(null);
    const video = videoFile(file);
    if (!video) return setError(t("sets.media.notVideo", { name: file.name }));
    setReading(true);
    setTaken(null);
    const [length, found] = await Promise.all([videoLength(video), readVideoTracks(video)]);
    setChosen({ file: video, length });
    setTracks(found);
    setReading(false);
    setLink("");
  };
  const paste = (text: string) => {
    setLink(text);
    setChosen(null);
    setTaken(null);
    setTracks({ ...NO_TRACKS });
    // Shared "at 1:05": it starts there.
    const read = deckYouTubeLink(text);
    if (read?.start) setStart(deckVideoTime(read.start));
  };

  const fromMedia = useFromMedia({
    set,
    kind: "video",
    onPick: ([one]) => {
      if (!one) return;
      setError(null);
      setChosen(null);
      setTaken(one);
      setTracks({ ...NO_TRACKS });
      setLink(one.youtube ? `https://youtu.be/${one.youtube}` : "");
      setStart(one.use?.start ? deckVideoTime(one.use.start, { exact: true }) : "");
      setEnd(one.use?.end ? deckVideoTime(one.use.end, { exact: true }) : "");
    },
  });

  const save = async () => {
    setError(null);
    setSending(true);
    const called = name.trim() || unnamed;
    const duration = taken ? taken.seconds : chosen ? chosen.length : keeps ? was.duration : null;
    const shown: SetMediaInput = { kind: "video", ...(youtube && { youtube: youtube.video }), fit, loop, muted: !sound, ...(from && { start: from }), ...(to && { end: to }), ...(duration && { duration }) };
    /** The file chosen here or in Media, put in the item: the set as it then is. */
    const send = (itemId: string) => {
      if (chosen) return api.uploadSetMedia(set.id, itemId, chosen.file, chosen.file.name, { language: tracks.own ?? undefined });
      return taken && !youtube ? api.addSetMediaFromMedia(set.id, itemId, { mediaIds: [taken.id] }) : null;
    };
    /** Its new languages and subtitles, once its video is there: the set as it then is, and what couldn't be sent. */
    const sendTracks = async (itemId: string): Promise<{ set?: SetlistDetail; problem?: string }> => {
      let changed: SetlistDetail | undefined;
      const failed: string[] = [];
      let reason = "";
      for (const { key, kind, language, name, file } of youtube ? [] : tracks.tracks) {
        if (!file || !language) continue;
        try {
          changed = await api.uploadSetMedia(set.id, itemId, file, file.name, { track: kind, language, name, ...(key === tracks.original && { original: true }) });
        } catch (err) {
          failed.push(file.name);
          reason ||= messageOf(err);
        }
      }
      return { set: changed, ...(failed.length > 0 && { problem: t("sets.media.someFailed", { names: failed.join(", "), reason }) }) };
    };
    const keepIt = async (itemId: string) => (keep && !taken ? await keepInMedia(itemId) : undefined);
    try {
      if (item) {
        await send(item.id);
        const changed = await api.updateSetlistItem(set.id, item.id, { media: { name: called, shown, ...(keeps && kept !== null && { tracks: tracksToKeep(tracks) }) } });
        const sent = await sendTracks(item.id);
        return onSaved(sent.set ?? changed, called, sent.problem ?? (await keepIt(item.id)));
      }
      const made = await newItem(called, shown);
      try {
        await send(made);
        // What's taken from Media comes with how it's usually shown: what's chosen here goes over it.
        if (taken && !youtube) await api.updateSetlistItem(set.id, made, { media: { name: called, shown } });
      } catch (err) {
        await api.removeSetlistItem(set.id, made);
        throw err;
      }
      const sent = await sendTracks(made);
      const notKept = await keepIt(made);
      onSaved(await api.getSetlist(set.id), called, sent.problem ?? notKept);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSending(false);
    }
  };

  if (fromMedia.picker) return fromMedia.picker;
  return (
    <MediaForm busy={sending} disabled={reading || wrongTimes || !(youtube || chosen || taken || keeps)} editing={!!item} error={error} onSubmit={() => void save()} status={sending && chosen ? t("sets.media.sendingVideo") : null}>
      <DropZone accept={VIDEO_ACCEPT} label={t(chosen || taken || keeps ? "sets.media.otherVideo" : "sets.media.chooseVideo")} hint={t("sets.media.videoKinds")} onFiles={(files) => void choose(files)} testId="set-media-video" />
      {fromMedia.button}
      {reading ? <Spinner className="size-4" /> : null}
      {chosen ? (
        <p className="flex min-w-0 items-center gap-2 text-sm" data-testid="set-media-file">
          <Film className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="truncate">{chosen.file.name}</span>
          {chosen.length ? <span className="shrink-0 text-muted-foreground tabular-nums">{deckVideoTime(chosen.length)}</span> : null}
        </p>
      ) : null}
      {taken && !taken.youtube ? (
        <p className="flex min-w-0 items-center gap-2 text-sm" data-testid="set-media-taken">
          <Film className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="truncate">{taken.name}</span>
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
      {film ? <Trimmer url={film} from={from ?? 0} to={to ?? null} onFrom={(at) => setStart(deckVideoTime(at, { exact: true }))} onTo={(at) => setEnd(deckVideoTime(at, { exact: true }))} /> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("sets.media.start")}>
          <Input value={start} placeholder="0:00" onChange={(event) => setStart(event.target.value)} data-testid="set-media-start" />
        </Field>
        <Field label={t("sets.media.end")}>
          <Input value={end} placeholder={(taken?.seconds ?? chosen?.length) ? deckVideoTime((taken?.seconds ?? chosen?.length)!) : was?.duration && keeps ? deckVideoTime(was.duration) : ""} onChange={(event) => setEnd(event.target.value)} data-testid="set-media-end" />
        </Field>
        {youtube ? null : <FitField value={fit} onChange={setFit} />}
      </div>
      {!youtube && (chosen || taken || (keeps && kept !== null)) ? <VideoTracksField value={tracks} onChange={setTracks} /> : null}
      {wrongTimes ? <FieldError>{t("sets.media.wrongTimes")}</FieldError> : null}
      <Check checked={sound} onChange={setSound} label={t("sets.media.sound")} testId="set-media-sound" />
      <Check checked={loop} onChange={setLoop} label={t("sets.media.loopVideo")} testId="set-media-loop" />
      {taken ? null : <KeepField set={set} checked={keep} onChange={setKeep} />}
    </MediaForm>
  );
}
