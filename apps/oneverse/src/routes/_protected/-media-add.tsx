import { deckYouTubeLink, type MediaItem, type MediaLibrary, type MediaLimits } from "@oneverse/core";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AUDIO_ACCEPT, audioFile, audioLength } from "@oneverse/planning/audio-file";
import { DropZone, Field } from "@oneverse/planning/components/set-media-fields";
import { PHOTO_ACCEPT, photoFile } from "@oneverse/planning/photo-file";
import { VIDEO_ACCEPT, videoFile, videoLength } from "@oneverse/planning/video-file";
import { mediaPlace, placeQuery } from "@oneverse/planning/use-media";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { FileDrop } from "@oneverse/ui/components/file-drop";
import { Input } from "@oneverse/ui/components/input";
import { apiClient } from "#/lib/api-client";

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** A file as it's sent, its length read here; null when it isn't one a set shows. */
async function toSend(file: File): Promise<{ file: File; seconds?: number } | null> {
  const photo = await photoFile(file).catch(() => null);
  if (photo) return { file: photo };
  const video = file.type.startsWith("audio/") ? null : videoFile(file);
  if (video) return { file: video, seconds: (await videoLength(video)) ?? undefined };
  const sound = audioFile(file);
  return sound && { file: sound, seconds: (await audioLength(sound)) ?? undefined };
}

/** Files dropped anywhere on the page (issue #943) for `library`, and for its `collection` when one is open; without a library, nothing can be added there. */
export function MediaDrop({ library, collection, bin = false, paused, onFiles }: { library: MediaLibrary | undefined; collection?: string; bin?: boolean; paused: boolean; onFiles: (files: File[]) => void }) {
  const { t } = useTranslation();
  const refused = bin || !library?.canAdd;
  return (
    <FileDrop onFiles={onFiles} paused={paused} refused={refused} title={t(refused ? "media.drop.refused" : "media.drop.title")}>
      {refused || !library ? (
        <p className="text-muted-foreground">{bin || !library?.name ? t("media.drop.elsewhere") : t("media.drop.onlyAdmins", { name: library.name })}</p>
      ) : (
        <>
          <p className="text-muted-foreground">
            {library.name ? t("media.drop.toOwner", { name: library.name }) : t("media.drop.toMine")}
            {collection ? ` ${t("media.drop.toCollection", { name: collection })}` : null}
          </p>
          <p className="text-sm text-muted-foreground">{t("media.add.kinds")}</p>
        </>
      )}
    </FileDrop>
  );
}

/** Files, or a YouTube video, added to one's own Media, a team's or an organisation's (issue #910); `files`, dropped on the page, are sent at once. */
export function AddMediaDialog({ library, files: dropped, onClose, onAdded }: { library: MediaLibrary; files?: File[]; onClose: () => void; onAdded: (added: MediaItem[]) => void }) {
  const { t } = useTranslation();
  const [limits, setLimits] = useState<MediaLimits | null>(null);
  const [sending, setSending] = useState<{ done: number; of: number } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [link, setLink] = useState("");
  const [name, setName] = useState("");
  const owner = placeQuery(mediaPlace(library));
  useEffect(() => {
    let live = true;
    apiClient.getMediaLimits(owner).then((found) => live && setLimits(found), () => undefined);
    return () => {
      live = false;
    };
  }, []);

  const send = async (files: File[]) => {
    setProblems([]);
    const refused: string[] = [];
    const failed: string[] = [];
    const added: MediaItem[] = [];
    let why = "";
    // One after the other: a phone converts one photo at a time.
    for (const [done, file] of files.entries()) {
      setSending({ done, of: files.length });
      const read = await toSend(file);
      if (!read) {
        refused.push(file.name);
        continue;
      }
      try {
        const item = await apiClient.uploadMedia(read.file, read.file.name, { ...owner, seconds: read.seconds });
        added.push(item);
      } catch (err) {
        failed.push(file.name);
        why ||= reason(err);
      }
    }
    setSending(null);
    const found = [...(refused.length ? [t("media.add.notTaken", { names: refused.join(", ") })] : []), ...(failed.length ? [t("media.add.someFailed", { names: failed.join(", "), reason: why })] : [])];
    setProblems(found);
    if (added.length) onAdded(added);
    if (!found.length) onClose();
  };
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !dropped) return;
    started.current = true;
    void send(dropped);
  }, []);
  const youtube = deckYouTubeLink(link);
  const addYouTube = async () => {
    if (!youtube) return;
    setProblems([]);
    setSending({ done: 0, of: 1 });
    try {
      const item = await apiClient.addYouTubeMedia({ ...owner, youtube: youtube.video, name: name.trim() || t("sets.media.youtubeName") });
      onAdded([item]);
      onClose();
    } catch (err) {
      setProblems([t("media.failed", { reason: reason(err) })]);
    } finally {
      setSending(null);
    }
  };

  return (
    // Closed while files are on their way, the rest wouldn't be sent.
    <Dialog open onOpenChange={(open) => !open && !sending && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto" data-testid="media-add-dialog">
        <DialogHeader>
          <DialogTitle>{t("media.add.title")}</DialogTitle>
          <DialogDescription>{library.name ? t("media.add.toOwner", { name: library.name }) : t("media.add.toMine")}</DialogDescription>
        </DialogHeader>
        {sending ? (
          <p role="status" className="py-8 text-center text-sm text-muted-foreground tabular-nums" data-testid="media-sending">
            {t("media.add.sending", { done: sending.done + 1, count: sending.of })}
          </p>
        ) : (
          <>
            <DropZone accept={[PHOTO_ACCEPT, VIDEO_ACCEPT, AUDIO_ACCEPT].join(",")} multiple label={t("media.add.choose")} hint={t("media.add.kinds")} onFiles={(files) => void send(files)} testId="media-files" />
            {limits ? (
              <p className="text-xs text-muted-foreground" data-testid="media-limits">
                {limits.maxSide ? t("media.add.smaller", { size: limits.maxSide === 1920 ? "Full HD" : "4K", video: limits.maxVideoMb }) : t("media.add.asUploaded", { picture: limits.maxPictureMb, video: limits.maxVideoMb })}
              </p>
            ) : null}
            <form
              className="flex flex-col gap-3 border-t pt-4"
              onSubmit={(event) => {
                event.preventDefault();
                void addYouTube();
              }}
            >
              <Field label={t("sets.media.youtube")}>
                <Input value={link} placeholder="https://www.youtube.com/watch?v=…" onChange={(event) => setLink(event.target.value)} data-testid="media-youtube" />
              </Field>
              {link.trim() && !youtube ? <FieldError>{t("sets.media.notYouTube")}</FieldError> : null}
              {youtube ? (
                <>
                  <Field label={t("media.add.youtubeName")}>
                    <Input value={name} maxLength={120} placeholder={t("sets.media.youtubeName")} onChange={(event) => setName(event.target.value)} data-testid="media-youtube-name" />
                  </Field>
                  <Button type="submit" className="self-end" data-testid="media-youtube-add">
                    {t("media.add.youtubeAdd")}
                  </Button>
                </>
              ) : null}
            </form>
          </>
        )}
        {problems.map((one) => (
          <FieldError key={one}>{one}</FieldError>
        ))}
      </DialogContent>
    </Dialog>
  );
}
